import { invalidateRelationshipData } from './relationshipCache'
import { useEffect, useRef } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useAuth } from '@/features/auth/api'
import { REALTIME_EVENTS, SOCKET_LIFECYCLE_EVENTS } from '@/domain/realtime/constants'
import { connectChatSocket, disconnectChatSocket, getChatSocket } from '@/lib/socket'
import { queryKeys } from '@/infrastructure/query/keys'
import { CONVERSATION_STALE_MS, FRIEND_STALE_MS } from '@/config/constants'
import type { ChatUser, FriendRequest } from '../types/friend.types'

/**
 * Alt-tab không làm dữ liệu cũ đi khi socket vẫn nối — chỉ tải lại khi cache
 * đã hết hạn (hoặc chưa từng được tải).
 */
export function isCacheStale(
  dataUpdatedAt: number | undefined,
  staleMs: number,
  now = Date.now(),
): boolean {
  return !dataUpdatedAt || now - dataUpdatedAt >= staleMs
}

export interface SocketReadyEvent {
  userId: string
}

export interface FriendRequestCreatedEvent {
  id: string
  user: {
    id: string
    name: string
    username: string
  }
}

export interface FriendRequestCancelledEvent {
  requestId: string
  requesterId: string
}

export interface FriendRequestAcceptedEvent {
  requestId: string
  addresseeId: string
}

export interface FriendRequestDeclinedEvent {
  requestId: string
  addresseeId: string
}

export interface FriendRemovedEvent {
  friendId: string
}

export function applyFriendRequestCreated(
  current: { incoming: FriendRequest[]; outgoing: FriendRequest[] } | undefined,
  event: FriendRequestCreatedEvent,
): { incoming: FriendRequest[]; outgoing: FriendRequest[] } {
  if (!event.user) return current ?? { incoming: [], outgoing: [] }
  const newReq: FriendRequest = {
    id: event.id,
    user: {
      id: event.user.id,
      name: event.user.name,
      username: event.user.username,
    },
    direction: 'incoming',
    createdAt: new Date().toISOString(),
  }
  if (!current) {
    return {
      incoming: [newReq],
      outgoing: [],
    }
  }
  if (current.incoming.some((r) => r.id === event.id)) return current
  return {
    ...current,
    incoming: [newReq, ...current.incoming],
  }
}

export function applyFriendRequestCancelled(
  current: { incoming: FriendRequest[]; outgoing: FriendRequest[] } | undefined,
  event: FriendRequestCancelledEvent,
): { incoming: FriendRequest[]; outgoing: FriendRequest[] } {
  if (!current) {
    return {
      incoming: [],
      outgoing: [],
    }
  }
  return {
    ...current,
    incoming: current.incoming.filter((r) => r.id !== event.requestId),
    outgoing: current.outgoing.filter((r) => r.id !== event.requestId),
  }
}

export function applyFriendRequestAccepted(
  current: { incoming: FriendRequest[]; outgoing: FriendRequest[] } | undefined,
  event: FriendRequestAcceptedEvent,
): { incoming: FriendRequest[]; outgoing: FriendRequest[] } {
  if (!current) {
    return {
      incoming: [],
      outgoing: [],
    }
  }
  return {
    ...current,
    incoming: current.incoming.filter((r) => r.id !== event.requestId),
    outgoing: current.outgoing.filter(
      (r) => r.id !== event.requestId && r.user.id !== event.addresseeId,
    ),
  }
}

export function applyFriendRequestDeclined(
  current: { incoming: FriendRequest[]; outgoing: FriendRequest[] } | undefined,
  event: FriendRequestDeclinedEvent,
): { incoming: FriendRequest[]; outgoing: FriendRequest[] } {
  if (!current) {
    return {
      incoming: [],
      outgoing: [],
    }
  }
  return {
    ...current,
    incoming: current.incoming.filter((r) => r.id !== event.requestId),
    outgoing: current.outgoing.filter(
      (r) => r.id !== event.requestId && r.user.id !== event.addresseeId,
    ),
  }
}

export function applyFriendRemoved(
  current: ChatUser[] | undefined,
  friendId: string,
): ChatUser[] | undefined {
  if (!current) return current
  return current.filter((f) => f.id !== friendId)
}

export function FriendRequestRealtime() {
  const { status } = useAuth()
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const disconnectedAt = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (status === 'anonymous') {
      disconnectedAt.current = undefined
      disconnectChatSocket()
      return
    }
    if (status !== 'authenticated') return

    const socket = getChatSocket()

    const handleFriendRequest = (event: FriendRequestCreatedEvent) => {
      // Cập nhật tức thì query cache cho friendRequests
      queryClient.setQueryData<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>(
        queryKeys.chat.friendRequests,
        (old) => applyFriendRequestCreated(old, event),
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.friendRequests })
      toast.info(t('chat.friendRequestNotificationTitle'), {
        id: `friend-request-${event.id}`,
        description: t('chat.friendRequestNotificationDescription', {
          name: event.user?.name || event.user?.username || '',
        }),
      })
    }

    const handleFriendRequestCancelled = (event: FriendRequestCancelledEvent) => {
      queryClient.setQueryData<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>(
        queryKeys.chat.friendRequests,
        (old) => applyFriendRequestCancelled(old, event),
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.friendRequests })
    }

    const handleFriendRemoved = (event?: FriendRemovedEvent) => {
      if (event?.friendId) {
        queryClient.setQueryData<ChatUser[]>(queryKeys.chat.friends, (old) =>
          applyFriendRemoved(old, event.friendId),
        )
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.friends })
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.conversations })
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.friendRequests })
    }

    const handleFriendRequestAccepted = (event: FriendRequestAcceptedEvent) => {
      const currentData = queryClient.getQueryData<{
        incoming: FriendRequest[]
        outgoing: FriendRequest[]
      }>(queryKeys.chat.friendRequests)
      const acceptedUser = currentData?.outgoing.find(
        (r) => r.id === event.requestId || r.user.id === event.addresseeId,
      )?.user

      queryClient.setQueryData<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>(
        queryKeys.chat.friendRequests,
        (old) => applyFriendRequestAccepted(old, event),
      )
      if (acceptedUser) {
        const friend = acceptedUser
        queryClient.setQueryData<ChatUser[]>(queryKeys.chat.friends, (old) => {
          if (!old) return [friend]
          if (old.some((f) => f.id === friend.id)) return old
          return [...old, friend]
        })
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.friendRequests })
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.friends })
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.conversations })
      toast.success(t('chat.friendRequestAccepted'), {
        id: `friend-request-accepted-${event.requestId}`,
      })
    }

    const handleFriendRequestDeclined = (event: FriendRequestDeclinedEvent) => {
      queryClient.setQueryData<{ incoming: FriendRequest[]; outgoing: FriendRequest[] }>(
        queryKeys.chat.friendRequests,
        (old) => applyFriendRequestDeclined(old, event),
      )
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.friendRequests })
    }

    const handleGenericNotification = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.friendRequests })
    }

    // Socket vẫn chạy khi tab ẩn nên alt-tab không đồng nghĩa dữ liệu cũ — chỉ
    // tải lại khi cache đã hết hạn, tránh 2 request mỗi lần quay lại tab.
    const refetchStale = (queryKey: QueryKey, staleMs: number) => {
      const updatedAt = queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0
      if (!isCacheStale(updatedAt, staleMs)) return
      void queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false })
    }

    const resyncStaleBadges = () => {
      refetchStale(queryKeys.chat.friendRequests, FRIEND_STALE_MS)
      refetchStale(queryKeys.chat.conversations, CONVERSATION_STALE_MS)
    }

    const handleReady = () => {
      if (disconnectedAt.current === undefined) {
        resyncStaleBadges()
        return
      }

      disconnectedAt.current = undefined
      const reconnectKeys = [
        queryKeys.chat.relationships,
        queryKeys.chat.blockedUsersRoot,
        queryKeys.chat.conversationRoot,
        queryKeys.chat.userSearchRoot,
        queryKeys.calls.history,
        queryKeys.calls.active,
        queryKeys.chat.friendRequests,
        queryKeys.chat.conversations,
        queryKeys.chat.friends,
      ]
      void Promise.all(
        reconnectKeys.map((queryKey) => queryClient.cancelQueries({ queryKey })),
      ).then(() =>
        Promise.all(reconnectKeys.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
      )
    }
    const handleDisconnect = () => {
      disconnectedAt.current ??= Date.now()
    }

    // Cơ chế tự phục hồi (Hội tụ dữ liệu): Lắng nghe khi người dùng quay lại tab
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        resyncStaleBadges()
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    socket.on(REALTIME_EVENTS.READY, handleReady)
    socket.on(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, handleDisconnect)
    const handleRelationship = () => {
      void invalidateRelationshipData(queryClient)
    }
    socket.on(REALTIME_EVENTS.RELATIONSHIP_UPDATED, handleRelationship)
    socket.on(REALTIME_EVENTS.FRIEND_REQUEST_NEW, handleFriendRequest)
    socket.on(REALTIME_EVENTS.FRIEND_REQUEST_CANCELLED, handleFriendRequestCancelled)
    socket.on(REALTIME_EVENTS.FRIEND_REQUEST_ACCEPTED, handleFriendRequestAccepted)
    socket.on(REALTIME_EVENTS.FRIEND_REQUEST_DECLINED, handleFriendRequestDeclined)
    socket.on(REALTIME_EVENTS.FRIEND_REMOVED, handleFriendRemoved)
    socket.on(REALTIME_EVENTS.NOTIFICATION, handleGenericNotification)
    socket.on(REALTIME_EVENTS.NOTIFICATION_NEW, handleGenericNotification)

    connectChatSocket()

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      socket.off(REALTIME_EVENTS.READY, handleReady)
      socket.off(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, handleDisconnect)
      socket.off(REALTIME_EVENTS.RELATIONSHIP_UPDATED, handleRelationship)
      socket.off(REALTIME_EVENTS.FRIEND_REQUEST_NEW, handleFriendRequest)
      socket.off(REALTIME_EVENTS.FRIEND_REQUEST_CANCELLED, handleFriendRequestCancelled)
      socket.off(REALTIME_EVENTS.FRIEND_REQUEST_ACCEPTED, handleFriendRequestAccepted)
      socket.off(REALTIME_EVENTS.FRIEND_REQUEST_DECLINED, handleFriendRequestDeclined)
      socket.off(REALTIME_EVENTS.FRIEND_REMOVED, handleFriendRemoved)
      socket.off(REALTIME_EVENTS.NOTIFICATION, handleGenericNotification)
      socket.off(REALTIME_EVENTS.NOTIFICATION_NEW, handleGenericNotification)
    }
  }, [queryClient, status, t])

  return null
}
