import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useAuth } from '@/features/auth/api'
import { REALTIME_EVENTS, SOCKET_LIFECYCLE_EVENTS } from '@/domain/realtime/constants'
import {
  connectChatSocket,
  disconnectChatSocket,
  getChatSocket,
  isChatSocketReady,
  type SocketConnectionStatus,
} from '@/lib/socket'
import {
  applyConfirmedRead,
  applyRealtimeReaction,
  CHAT_QUERY_KEYS,
  type MessagePageParam,
} from '@/features/messaging/hooks/useMessages'
import {
  getConversationMessageChanges,
  getConversationMessages,
} from '@/features/messaging/api/message.api'
import { getConversationById, getGroupMembers } from '@/features/conversation/api/conversation.api'
import { updateConversationLastMessage } from '@/features/conversation/utils/chat.mapper'
import {
  fetchMissedMessages,
  fetchTimelineChanges,
  mergeTimelineEvents,
  redactRevokedMessage,
  redactRevokedReply,
  type TimelineSyncEvents,
  updateSyncedMessages,
  updateSyncedReply,
} from '@/features/messaging/utils/messageSync'
import { releaseConversationMessagePreviews } from '@/features/messaging/utils/messageSend'
import { markMessageHidden } from '@/features/messaging/utils/messageVisibility'
import type {
  MessageReactionPayload,
  MessageReplyTarget,
  MessageResponse,
  MessageRevokedPayload,
  MessageTimelineResponse,
  ReadUpdatedPayload,
  TypingEventPayload,
} from '@/features/messaging/types/message.types'
import type { ConversationResponse } from '@/features/conversation/types/conversation.types'
import { queryKeys } from '@/infrastructure/query/keys'
import { ROUTES } from '@/config/constants'
import { ApiError } from '@/infrastructure/api/errors'
import { useAuthStore } from '@/infrastructure/auth/auth-store'

const TYPING_STALE_TIMEOUT_MS = 4_500
const SYNC_MISSED_MESSAGES_FRESH_MS = 60_000
const CONVERSATIONS_INVALIDATION_DELAY_MS = 300

export type PartnerTypingMap = Record<string, string[]>

export function updateTypingUsers(
  current: PartnerTypingMap,
  data: TypingEventPayload,
  currentUserId?: string,
): PartnerTypingMap {
  if (data.userId === currentUserId) return current

  const existing = current[data.conversationId] ?? []
  const users = data.isTyping
    ? existing.includes(data.userId)
      ? existing
      : [...existing, data.userId]
    : existing.filter((id) => id !== data.userId)

  if (users.length === 0) {
    const next = { ...current }
    delete next[data.conversationId]
    return next
  }
  return { ...current, [data.conversationId]: users }
}

export function removeTypingUser(
  current: PartnerTypingMap,
  conversationId: string,
  userId: string,
): PartnerTypingMap {
  const currentUsers = current[conversationId]
  if (!currentUsers?.includes(userId)) return current

  const users = currentUsers.filter((id) => id !== userId)
  if (users.length === 0) {
    const next = { ...current }
    delete next[conversationId]
    return next
  }
  return { ...current, [conversationId]: users }
}

// Id message đã xử lý trong phiên — dedup socket replay cho cả hội thoại chưa mở
// (không có message cache). Bounded đơn giản: đầy thì xóa hết, không giữ rác phiên dài.
const DELIVERED_MESSAGE_ID_LIMIT = 5_000
const deliveredMessageIds = new Set<string>()

function isDeliveredMessage(message: MessageResponse): boolean {
  return deliveredMessageIds.has(message.id)
}

function rememberDeliveredMessage(message: MessageResponse): void {
  if (deliveredMessageIds.size >= DELIVERED_MESSAGE_ID_LIMIT) deliveredMessageIds.clear()
  deliveredMessageIds.add(message.id)
}

export function mergeMessagesByTime(
  existing: MessageResponse[],
  incoming: MessageResponse[],
): MessageResponse[] {
  const messages = new Map(existing.map((message) => [message.id, message]))
  incoming.forEach((message) => messages.set(message.id, message))
  return [...messages.values()].sort(
    (left, right) =>
      Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id),
  )
}

export function reconnectCursor(pages: MessageTimelineResponse[]): string | undefined {
  return mergeMessagesByTime(
    [],
    pages.flatMap((page) => page.items).filter((message) => !message.id.startsWith('temp-')),
  ).at(-1)?.id
}

export function correlateSentMessage(
  messages: MessageResponse[],
  id: string,
  clientMsgId: string,
): MessageResponse[] {
  const existing = messages.find((message) => message.id === id)
  return messages.flatMap((message) => {
    if (message === existing) return [{ ...message, clientMsgId }]
    if (message.clientMsgId !== clientMsgId) return [message]
    if (existing && existing !== message) return []
    return [{ ...message, id }]
  })
}

export function useChatRealtime(activeConversationId: string | null) {
  const { userId, status } = useAuth()
  const sessionGeneration = useAuthStore((state) => state.generation)
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [partnerTypingMap, setPartnerTypingMap] = useState<PartnerTypingMap>({})
  const typingExpiryTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const verificationGeneration = useRef(0)
  const verificationAbort = useRef<AbortController | null>(null)
  const retryVerification = useRef<(() => void) | null>(null)
  const verifyActiveConversationRef = useRef<((conversationId: string) => void) | null>(null)
  const activeConversationIdRef = useRef(activeConversationId)
  const userIdRef = useRef(userId)
  const translationRef = useRef(t)
  const navigateRef = useRef(navigate)
  const conversationsInvalidateTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlightSyncRequests = useRef(new Map<string, Promise<void>>())
  const lastSyncedMap = useRef(new Map<string, number>())
  const revokedConversationIds = useRef(new Set<string>())
  const readCursors = useRef({
    generation: useAuthStore.getState().generation,
    // createdAt = vị trí timeline của message con trỏ (resolve từ cache local);
    // readAt chỉ dùng để xếp thứ tự sự kiện, không dùng để phân loại tin đã đọc.
    cursors: new Map<string, { id: string; createdAt: number | null; readAt: number }>(),
  })
  const [conversationAccess, setConversationAccess] = useState<
    'verifying' | 'allowed' | 'revoked' | 'retryable-error'
  >(activeConversationId ? 'verifying' : 'allowed')
  const conversationTrustMap = useRef<Map<string, { verifiedAt: number; joinGeneration?: string }>>(
    new Map(),
  )
  const [connectionStatus, setConnectionStatus] = useState<SocketConnectionStatus | null>(() => {
    if (status !== 'authenticated') return null
    const socket = getChatSocket()
    return isChatSocketReady() ? 'connected' : socket.active ? 'connecting' : 'disconnected'
  })

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId
    userIdRef.current = userId
    translationRef.current = t
    navigateRef.current = navigate
  }, [activeConversationId, navigate, t, userId])

  // 1. Quản lý kết nối socket theo trạng thái đăng nhập
  useEffect(() => {
    if (status === 'anonymous') {
      disconnectChatSocket()
      return
    }
    if (status !== 'authenticated') return

    connectChatSocket()
  }, [status])

  // 2. Đăng ký realtime event listeners
  useEffect(() => {
    if (status !== 'authenticated') return

    const socket = getChatSocket()
    let syncGeneration = 0
    const inFlightSync = inFlightSyncRequests.current
    const eventsDuringSync = new Map<string, TimelineSyncEvents>()
    const timersForEffect = typingExpiryTimers.current
    const debouncedInvalidateConversations = () => {
      if (conversationsInvalidateTimer.current) return
      conversationsInvalidateTimer.current = setTimeout(() => {
        conversationsInvalidateTimer.current = null
        void queryClient.invalidateQueries({ queryKey: CHAT_QUERY_KEYS.conversations })
      }, CONVERSATIONS_INVALIDATION_DELAY_MS)
    }
    const currentReadCursors = () => {
      const generation = useAuthStore.getState().generation
      if (readCursors.current.generation !== generation) {
        readCursors.current = { generation, cursors: new Map() }
      }
      return readCursors.current.cursors
    }
    // Vị trí timeline của message con trỏ lấy từ cache local — cùng ngữ nghĩa với
    // watermark `received_at <= received_at(message con trỏ)` của Signal Desktop:
    // "đã đọc" chốt theo vị trí trên timeline, không theo wall-clock lúc người dùng đọc.
    const findCachedMessageCreatedAt = (
      conversationId: string,
      messageId: string,
    ): number | null => {
      const conversations = queryClient.getQueryData<ConversationResponse[]>(
        CHAT_QUERY_KEYS.conversations,
      )
      const lastMessage = conversations?.find(
        (item) => item.id === conversationId,
      )?.lastMessageDetail
      const pages = queryClient.getQueryData<
        InfiniteData<MessageTimelineResponse, MessagePageParam>
      >(CHAT_QUERY_KEYS.messages(conversationId))
      const live = queryClient.getQueryData<MessageResponse[]>(
        CHAT_QUERY_KEYS.liveMessages(conversationId),
      )
      const found =
        (lastMessage?.id === messageId ? lastMessage : undefined) ??
        pages?.pages.flatMap((page) => page.items).find((item) => item.id === messageId) ??
        live?.find((item) => item.id === messageId)
      const createdAt = found ? Date.parse(found.createdAt) : NaN
      return Number.isNaN(createdAt) ? null : createdAt
    }
    const isReadByCursor = (conversationId: string, message: MessageResponse) => {
      const cursor = currentReadCursors().get(conversationId)
      if (!cursor) return false
      if (cursor.id === message.id) return true
      const createdAt = Date.parse(message.createdAt)
      if (Number.isNaN(createdAt)) return false
      if (cursor.createdAt === null) {
        // Message con trỏ chưa có trong cache lúc nhận event — resolve lại khi
        // cần phân loại (replay thường kéo chính message đó về cache).
        cursor.createdAt = findCachedMessageCreatedAt(conversationId, cursor.id)
      }
      if (cursor.createdAt !== null) {
        // Đúng thứ tự timeline (createdAt, id) của backend: tin đứng trước hoặc
        // tại con trỏ đã được đọc; tin đứng sau con trỏ thì chưa, kể cả khi nó
        // được tạo trước thời điểm mark-read bị xử lý.
        return (
          createdAt < cursor.createdAt ||
          (createdAt === cursor.createdAt && message.id <= cursor.id)
        )
      }
      // Không resolve được vị trí con trỏ → xấp xỉ bằng readAt (xem MUTATION_AUDIT_45).
      return createdAt <= cursor.readAt
    }
    const removeTypingMember = (conversationId: string, typingUserId: string) => {
      const timerKey = `${conversationId}:${typingUserId}`
      const timer = timersForEffect.get(timerKey)
      if (timer) clearTimeout(timer)
      timersForEffect.delete(timerKey)
      setPartnerTypingMap((current) => removeTypingUser(current, conversationId, typingUserId))
    }
    const clearConversationTyping = (conversationId: string) => {
      const timerPrefix = `${conversationId}:`
      for (const [timerKey, timer] of timersForEffect) {
        if (!timerKey.startsWith(timerPrefix)) continue
        clearTimeout(timer)
        timersForEffect.delete(timerKey)
      }
      setPartnerTypingMap((current) => {
        if (!current[conversationId]) return current
        const next = { ...current }
        delete next[conversationId]
        return next
      })
    }
    const syncVersionedTimeline = async (
      conversationId: string,
      cursor: string,
      isCurrent: () => boolean,
    ) => {
      const events: TimelineSyncEvents = {
        hidden: new Set(),
        edits: new Map(),
        revocations: new Map(),
        reactions: new Map(),
      }
      eventsDuringSync.set(conversationId, events)
      const timelineKey = CHAT_QUERY_KEYS.messages(conversationId)
      const liveKey = CHAT_QUERY_KEYS.liveMessages(conversationId)
      try {
        const batch = await fetchTimelineChanges(cursor, (next) =>
          getConversationMessageChanges(conversationId, next),
        )
        if (!isCurrent()) return
        const timeline =
          queryClient.getQueryData<InfiniteData<MessageTimelineResponse, MessagePageParam>>(
            timelineKey,
          )
        if (timeline?.pages[0]?.syncCursor !== cursor) return
        if (!batch) {
          queryClient.setQueryData<MessageResponse[]>(liveKey, (old) =>
            old?.filter((message) => message.id.startsWith('temp-')),
          )
          await queryClient.resetQueries(
            { queryKey: timelineKey, exact: true },
            { throwOnError: true },
          )
        } else {
          events.hidden.forEach((id) => batch.removed.add(id))
          batch.removed.forEach((id) => markMessageHidden(queryClient, conversationId, id))
          mergeTimelineEvents(batch.messages, events)
          const cachedIds = new Set(
            timeline.pages.flatMap((page) => page.items.map(({ id }) => id)),
          )
          const updateMessages = (items: MessageResponse[]) =>
            updateSyncedMessages(items, batch.messages, batch.removed, events)
          queryClient.setQueryData(timelineKey, {
            ...timeline,
            pages: timeline.pages.map((page, index) => ({
              ...page,
              ...(index === 0 && { syncCursor: batch.cursor }),
              items: updateMessages(page.items),
            })),
          })
          queryClient.setQueryData<MessageResponse[]>(liveKey, (old = []) => {
            const liveIds = new Set(old.map(({ id }) => id))
            const added = [...batch.created].flatMap((id) => {
              const message = batch.messages.get(id)
              return message && !batch.removed.has(id) && !cachedIds.has(id) && !liveIds.has(id)
                ? [message]
                : []
            })
            return mergeMessagesByTime(updateMessages(old), updateMessages(added))
          })
          for (const id of new Set([...batch.messages.keys(), ...batch.removed])) {
            queryClient.setQueryData<MessageReplyTarget | null>(
              CHAT_QUERY_KEYS.replyTarget(conversationId, id),
              (old) => updateSyncedReply(old, batch.messages, batch.removed, events),
            )
          }
          if (
            batch.removed.size ||
            [...batch.messages.values()].some(({ deletedAt }) => deletedAt)
          ) {
            void queryClient.invalidateQueries({
              queryKey: CHAT_QUERY_KEYS.mediaArchive(conversationId),
            })
          }
        }
        if (isCurrent()) lastSyncedMap.current.set(conversationId, Date.now())
      } finally {
        if (eventsDuringSync.get(conversationId) === events) eventsDuringSync.delete(conversationId)
      }
    }

    const syncMissedMessages = (conversationId: string, force = false): Promise<void> => {
      const inFlight = inFlightSync.get(conversationId)
      if (inFlight) return inFlight
      if (
        !force &&
        isChatSocketReady() &&
        Date.now() - (lastSyncedMap.current.get(conversationId) ?? 0) <
          SYNC_MISSED_MESSAGES_FRESH_MS
      ) {
        return Promise.resolve()
      }

      const attempt = syncGeneration
      const isCurrent = () =>
        attempt === syncGeneration &&
        useAuthStore.getState().generation === sessionGeneration &&
        !revokedConversationIds.current.has(conversationId)
      const request = (async () => {
        const refreshTimeline = async () => {
          await queryClient.invalidateQueries(
            { queryKey: CHAT_QUERY_KEYS.messages(conversationId) },
            { cancelRefetch: false, throwOnError: true },
          )
          lastSyncedMap.current.set(conversationId, Date.now())
        }
        const timeline = queryClient.getQueryData<
          InfiniteData<MessageTimelineResponse, MessagePageParam>
        >(CHAT_QUERY_KEYS.messages(conversationId))
        const syncCursor = timeline?.pages[0]?.syncCursor
        if (syncCursor) {
          if (!force) {
            const state = queryClient.getQueryState(CHAT_QUERY_KEYS.messages(conversationId))
            if (
              state &&
              !state.isInvalidated &&
              isChatSocketReady() &&
              Date.now() - state.dataUpdatedAt < SYNC_MISSED_MESSAGES_FRESH_MS
            )
              return
          }
          await syncVersionedTimeline(conversationId, syncCursor, isCurrent)
          return
        }
        if (force) {
          await refreshTimeline()
          return
        }
        const cursor = reconnectCursor(timeline?.pages ?? [])
        if (!cursor) return

        let missed: MessageResponse[]
        try {
          missed = await fetchMissedMessages(cursor, (after) =>
            getConversationMessages(conversationId, undefined, 20, after),
          )
        } catch (error) {
          if (!(error instanceof ApiError) || error.code !== 'MESSAGE_NOT_FOUND') throw error
          if (isCurrent()) await refreshTimeline()
          return
        }
        if (!isCurrent()) return

        if (missed.length > 0) {
          queryClient.setQueryData<MessageResponse[]>(
            CHAT_QUERY_KEYS.liveMessages(conversationId),
            (old) => mergeMessagesByTime(missed, old ?? []),
          )
        }
        // Không invalidate timeline: missed đã nằm trong liveMessages, còn refetch
        // infinite query sẽ tải lại mọi trang đã load và presign lại toàn bộ media.
        lastSyncedMap.current.set(conversationId, Date.now())
      })()

      inFlightSync.set(conversationId, request)
      void request.then(
        () => {
          if (inFlightSync.get(conversationId) === request) {
            inFlightSync.delete(conversationId)
          }
        },
        () => {
          if (inFlightSync.get(conversationId) === request) {
            inFlightSync.delete(conversationId)
          }
        },
      )
      return request
    }

    const clearRemovedConversation = (conversationId: string) => {
      revokedConversationIds.current.add(conversationId)
      conversationTrustMap.current.delete(conversationId)
      clearConversationTyping(conversationId)
      releaseConversationMessagePreviews(conversationId)
      queryClient.removeQueries({ queryKey: CHAT_QUERY_KEYS.messages(conversationId) })
      queryClient.removeQueries({ queryKey: CHAT_QUERY_KEYS.liveMessages(conversationId) })
      queryClient.removeQueries({ queryKey: CHAT_QUERY_KEYS.mediaArchive(conversationId) })
      queryClient.removeQueries({ queryKey: queryKeys.chat.conversation(conversationId) })
      queryClient.removeQueries({ queryKey: queryKeys.chat.groupMembers(conversationId) })
      queryClient.setQueryData<ConversationResponse[]>(CHAT_QUERY_KEYS.conversations, (old) =>
        old?.filter((conversation) => conversation.id !== conversationId),
      )
      if (activeConversationIdRef.current === conversationId) {
        verificationGeneration.current += 1
        verificationAbort.current?.abort()
        setConversationAccess('revoked')
        navigateRef.current(ROUTES.messages)
      }
    }

    const verifyConversation = async (
      conversationId: string,
      options: { background?: boolean; recoverMissed?: boolean } = {},
    ) => {
      const generation = ++verificationGeneration.current
      verificationAbort.current?.abort()
      const abortController = new AbortController()
      verificationAbort.current = abortController
      if (!options.background) {
        setConversationAccess('verifying')
      }
      try {
        await queryClient.cancelQueries({ queryKey: queryKeys.chat.groupMembers(conversationId) })
        const cached = queryClient.getQueryData<ConversationResponse>(
          queryKeys.chat.conversation(conversationId),
        )
        const conversation = await getConversationById(conversationId, abortController.signal)
        if (
          generation !== verificationGeneration.current ||
          useAuthStore.getState().generation !== sessionGeneration
        )
          return

        const changedMembership = Boolean(
          cached?.joinGeneration &&
          conversation.joinGeneration &&
          cached.joinGeneration !== conversation.joinGeneration,
        )
        if (changedMembership) {
          releaseConversationMessagePreviews(conversationId)
          queryClient.removeQueries({ queryKey: CHAT_QUERY_KEYS.messages(conversationId) })
          queryClient.removeQueries({ queryKey: CHAT_QUERY_KEYS.liveMessages(conversationId) })
          queryClient.removeQueries({ queryKey: CHAT_QUERY_KEYS.mediaArchive(conversationId) })
        }

        revokedConversationIds.current.delete(conversationId)

        queryClient.setQueryData(queryKeys.chat.conversation(conversationId), conversation)
        if (conversation.kind === 'GROUP') {
          const members = await getGroupMembers(conversationId, abortController.signal)
          if (generation !== verificationGeneration.current) return
          queryClient.setQueryData(queryKeys.chat.groupMembers(conversationId), members)
        }
        queryClient.setQueryData<ConversationResponse[]>(CHAT_QUERY_KEYS.conversations, (current) =>
          current?.map((item) => (item.id === conversationId ? conversation : item)),
        )
        if (generation !== verificationGeneration.current) return
        conversationTrustMap.current.set(conversationId, {
          verifiedAt: Date.now(),
          joinGeneration: conversation.joinGeneration,
        })
        if (activeConversationIdRef.current === conversationId) setConversationAccess('allowed')
        await syncMissedMessages(conversationId, options.recoverMissed || changedMembership)
      } catch (error: unknown) {
        if (generation !== verificationGeneration.current) return
        if (abortController.signal.aborted) return
        if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
          clearRemovedConversation(conversationId)
          return
        }
        if (!options.background) {
          if (activeConversationIdRef.current === conversationId) {
            setConversationAccess('retryable-error')
            toast.error(translationRef.current('chat.messagesLoadError'))
          }
        }
      } finally {
        if (verificationAbort.current === abortController) verificationAbort.current = null
      }
    }
    retryVerification.current = () => {
      const currentConversationId = activeConversationIdRef.current
      if (!currentConversationId) return
      conversationTrustMap.current.delete(currentConversationId)
      void verifyConversation(currentConversationId)
    }

    const verifyActiveConversation = (conversationId: string) => {
      const cachedTrust = conversationTrustMap.current.get(conversationId)
      const inboxConversation = queryClient
        .getQueryData<ConversationResponse[]>(CHAT_QUERY_KEYS.conversations)
        ?.find((c) => c.id === conversationId)
      const cachedDetail = queryClient.getQueryData<ConversationResponse>(
        queryKeys.chat.conversation(conversationId),
      )
      const cachedConversation = inboxConversation ?? cachedDetail

      // 1. Direct chat (1-1 bạn bè): cho phép tức thì từ cache; reconnect mới xác thực lại
      if (cachedConversation && cachedConversation.kind === 'DIRECT') {
        const trust = conversationTrustMap.current.get(conversationId)
        if (!trust) {
          conversationTrustMap.current.set(conversationId, { verifiedAt: Date.now() })
        }
        setConversationAccess('allowed')
        void syncMissedMessages(conversationId).catch(() => {})
        return
      }

      // 2. Group chat đã verified trong phiên
      if (cachedTrust) {
        const inboxGeneration = cachedConversation?.joinGeneration
        if (
          inboxGeneration &&
          cachedTrust.joinGeneration &&
          inboxGeneration !== cachedTrust.joinGeneration
        ) {
          // Lệch epoch: dọn cache cũ ngay lập tức trước khi render để chống flash tin nhắn cũ
          releaseConversationMessagePreviews(conversationId)
          queryClient.removeQueries({ queryKey: CHAT_QUERY_KEYS.messages(conversationId) })
          queryClient.removeQueries({ queryKey: CHAT_QUERY_KEYS.liveMessages(conversationId) })
          queryClient.removeQueries({ queryKey: CHAT_QUERY_KEYS.mediaArchive(conversationId) })
          conversationTrustMap.current.delete(conversationId)
          void verifyConversation(conversationId)
          return
        }

        setConversationAccess('allowed')
        void syncMissedMessages(conversationId).catch(() => {})
        if (Date.now() - cachedTrust.verifiedAt >= 5 * 60_000) {
          void verifyConversation(conversationId, { background: true })
        }
        return
      }

      void verifyConversation(conversationId)
    }
    verifyActiveConversationRef.current = verifyActiveConversation

    let needsReconnectVerification = false
    const handleReady = () => {
      setConnectionStatus('connected')
      if (!needsReconnectVerification) return
      needsReconnectVerification = false
      lastSyncedMap.current.clear()
      const currentConversationId = activeConversationIdRef.current
      if (currentConversationId) {
        void verifyConversation(currentConversationId, { recoverMissed: true })
      } else {
        setConversationAccess('allowed')
      }
    }
    const handleDisconnect = () => {
      needsReconnectVerification = true
      syncGeneration += 1
      inFlightSync.clear()
      verificationGeneration.current += 1
      verificationAbort.current?.abort()
      setConnectionStatus('disconnected')
      conversationTrustMap.current.clear()
      lastSyncedMap.current.clear()
      if (activeConversationIdRef.current) setConversationAccess('verifying')
      timersForEffect.forEach((timer) => clearTimeout(timer))
      timersForEffect.clear()
      setPartnerTypingMap({})
    }
    const handleConnectError = () => setConnectionStatus('error')
    const handleReconnectAttempt = () => setConnectionStatus('connecting')

    socket.on(REALTIME_EVENTS.READY, handleReady)
    socket.on(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, handleDisconnect)
    socket.on(SOCKET_LIFECYCLE_EVENTS.CONNECT_ERROR, handleConnectError)
    socket.io.on(SOCKET_LIFECYCLE_EVENTS.RECONNECT_ATTEMPT, handleReconnectAttempt)

    const handleMessageCorrelated = ({
      conversationId,
      id,
      clientMsgId,
    }: {
      conversationId: string
      id: string
      clientMsgId: string
    }) => {
      queryClient.setQueryData<MessageResponse[]>(
        CHAT_QUERY_KEYS.liveMessages(conversationId),
        (old) => (old ? correlateSentMessage(old, id, clientMsgId) : old),
      )
    }

    // A. Nhận tin nhắn mới
    const handleNewMessage = (msg: MessageResponse) => {
      const convId = msg.conversationId
      if (revokedConversationIds.current.has(convId)) return
      const alreadyRead = isReadByCursor(convId, msg)
      if (msg.senderId !== userIdRef.current) removeTypingMember(convId, msg.senderId)

      const sameMessage = (message: MessageResponse) =>
        message.id === msg.id ||
        Boolean(message.clientMsgId && message.clientMsgId === msg.clientMsgId)
      const timeline = queryClient.getQueryData<
        InfiniteData<MessageTimelineResponse, MessagePageParam>
      >(CHAT_QUERY_KEYS.messages(convId))
      // Echo/replay từ socket có thể phát lại message:new — tin đã xử lý hoặc đã nằm
      // trong cache thì không được cộng thêm unread (đếm đôi badge).
      const knownBefore =
        isDeliveredMessage(msg) ||
        Boolean(timeline?.pages.some((page) => page.items.some(sameMessage))) ||
        Boolean(
          queryClient
            .getQueryData<MessageResponse[]>(CHAT_QUERY_KEYS.liveMessages(convId))
            ?.some(sameMessage),
        )

      // Cập nhật messages cache nếu đang có dữ liệu trong cache
      if (
        convId === activeConversationIdRef.current ||
        queryClient.getQueryData(CHAT_QUERY_KEYS.messages(convId))
      ) {
        queryClient.setQueryData<MessageResponse[]>(CHAT_QUERY_KEYS.liveMessages(convId), (old) => {
          const alreadyLoaded = timeline?.pages.some((page) => page.items.some(sameMessage))
          if (alreadyLoaded) {
            return old?.filter((m) => !sameMessage(m))
          }

          if (!old) return [msg]
          let replaced = false
          const updated = old.map((m) => {
            if (sameMessage(m)) {
              replaced = true
              return m.clientMsgId ? { ...msg, clientMsgId: m.clientMsgId } : msg
            }
            return m
          })
          return replaced ? updated : [...updated, msg]
        })
      }

      // Cập nhật conversations list
      const conversations = queryClient.getQueryData<ConversationResponse[]>(
        CHAT_QUERY_KEYS.conversations,
      )
      if (conversations?.some((conversation) => conversation.id === convId)) {
        queryClient.setQueryData<ConversationResponse[]>(CHAT_QUERY_KEYS.conversations, (old) =>
          old?.map((conversation) => {
            if (conversation.id !== convId) return conversation
            return {
              ...updateConversationLastMessage(conversation, msg),
              unreadCount:
                msg.senderId === userIdRef.current || knownBefore || alreadyRead
                  ? conversation.unreadCount
                  : (conversation.unreadCount || 0) + 1,
            }
          }),
        )
      } else {
        debouncedInvalidateConversations()
      }
      rememberDeliveredMessage(msg)
    }

    // B. Tin nhắn được chỉnh sửa
    const handleMessageUpdated = (updated: {
      id: string
      conversationId: string
      body: string
      editedAt: string
    }) => {
      const edits = eventsDuringSync.get(updated.conversationId)?.edits
      if (edits && updated.editedAt > (edits.get(updated.id)?.editedAt ?? '')) {
        edits.set(updated.id, { body: updated.body, editedAt: updated.editedAt })
      }
      queryClient.setQueryData<InfiniteData<MessageTimelineResponse, MessagePageParam>>(
        CHAT_QUERY_KEYS.messages(updated.conversationId),
        (old) => {
          if (!old) return old
          return {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.map((m) =>
                m.id === updated.id && !m.deletedAt
                  ? { ...m, body: updated.body, editedAt: updated.editedAt }
                  : m.replyTarget?.id === updated.id && !m.replyTarget.deletedAt
                    ? { ...m, replyTarget: { ...m.replyTarget, body: updated.body } }
                    : m,
              ),
            })),
          }
        },
      )
      queryClient.setQueryData<MessageResponse[]>(
        CHAT_QUERY_KEYS.liveMessages(updated.conversationId),
        (old) =>
          old?.map((message) =>
            message.id === updated.id && !message.deletedAt
              ? { ...message, body: updated.body, editedAt: updated.editedAt }
              : message.replyTarget?.id === updated.id && !message.replyTarget.deletedAt
                ? { ...message, replyTarget: { ...message.replyTarget, body: updated.body } }
                : message,
          ),
      )

      debouncedInvalidateConversations()
    }

    // C. Tin nhắn bị thu hồi
    const handleMessageRevoked = (revoked: MessageRevokedPayload) => {
      eventsDuringSync.get(revoked.conversationId)?.revocations.set(revoked.id, revoked.deletedAt)
      queryClient.setQueryData<MessageReplyTarget | null>(
        CHAT_QUERY_KEYS.replyTarget(revoked.conversationId, revoked.id),
        (old) => (old ? redactRevokedReply(old, revoked.deletedAt) : old),
      )
      const redact = (message: MessageResponse) => {
        if (message.id === revoked.id) return redactRevokedMessage(message, revoked.deletedAt)
        if (message.replyTarget?.id === revoked.id) {
          return {
            ...message,
            replyTarget: redactRevokedReply(message.replyTarget, revoked.deletedAt),
          }
        }
        return message
      }
      queryClient.setQueryData<InfiniteData<MessageTimelineResponse, MessagePageParam>>(
        CHAT_QUERY_KEYS.messages(revoked.conversationId),
        (old) =>
          old && {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.map(redact),
            })),
          },
      )
      queryClient.setQueryData<MessageResponse[]>(
        CHAT_QUERY_KEYS.liveMessages(revoked.conversationId),
        (old) => old?.map(redact),
      )

      debouncedInvalidateConversations()
      void queryClient.invalidateQueries({
        queryKey: CHAT_QUERY_KEYS.mediaArchive(revoked.conversationId),
      })
    }

    const handleMessageHidden = ({
      conversationId,
      messageId,
    }: {
      conversationId: string
      messageId: string
    }) => {
      markMessageHidden(queryClient, conversationId, messageId)
      eventsDuringSync.get(conversationId)?.hidden.add(messageId)
      queryClient.setQueryData<InfiniteData<MessageTimelineResponse, MessagePageParam>>(
        CHAT_QUERY_KEYS.messages(conversationId),
        (old) =>
          old && {
            ...old,
            pages: old.pages.map((page) => ({
              ...page,
              items: page.items.filter((message) => message.id !== messageId),
            })),
          },
      )
      queryClient.setQueryData<MessageResponse[]>(
        CHAT_QUERY_KEYS.liveMessages(conversationId),
        (old) => old?.filter((message) => message.id !== messageId),
      )
      debouncedInvalidateConversations()
      void queryClient.invalidateQueries({ queryKey: CHAT_QUERY_KEYS.mediaArchive(conversationId) })
    }

    // D. Đối phương đang gõ phím
    const handleTyping = (data: TypingEventPayload) => {
      if (data.userId === userIdRef.current) return

      const timerKey = `${data.conversationId}:${data.userId}`
      const oldTimer = timersForEffect.get(timerKey)
      if (oldTimer) clearTimeout(oldTimer)
      timersForEffect.delete(timerKey)

      setPartnerTypingMap((prev) => updateTypingUsers(prev, data, userIdRef.current))

      if (data.isTyping) {
        const timer = setTimeout(() => {
          timersForEffect.delete(timerKey)
          setPartnerTypingMap((prev) => removeTypingUser(prev, data.conversationId, data.userId))
        }, TYPING_STALE_TIMEOUT_MS)
        timersForEffect.set(timerKey, timer)
      }
    }

    const handleReadUpdated = (event: ReadUpdatedPayload) => {
      if (event.userId !== userIdRef.current) return
      const cursors = currentReadCursors()
      const readAt = Date.parse(event.readAt)
      const current = cursors.get(event.conversationId)
      const nextCreatedAt = findCachedMessageCreatedAt(
        event.conversationId,
        event.lastReadMessageId,
      )
      if (current) {
        const currentCreatedAt =
          current.createdAt ?? findCachedMessageCreatedAt(event.conversationId, current.id)
        if (nextCreatedAt !== null && currentCreatedAt !== null) {
          // Ưu tiên vị trí timeline: updateLastRead phía server no-op khi mark-read
          // ngược (scroll ngược) nhưng vẫn emit event với readAt mới — không được
          // để event không làm cursor tiến lên đánh lùi cursor (Signal: "never go backwards").
          if (
            nextCreatedAt < currentCreatedAt ||
            (nextCreatedAt === currentCreatedAt && event.lastReadMessageId <= current.id)
          )
            return
        } else if (!Number.isNaN(readAt) && readAt <= current.readAt) {
          // Không có vị trí để so → xếp thứ tự theo thời điểm sự kiện.
          return
        }
      }
      cursors.set(event.conversationId, {
        id: event.lastReadMessageId,
        createdAt: nextCreatedAt,
        readAt: Number.isNaN(readAt) ? (current?.readAt ?? 0) : readAt,
      })
      applyConfirmedRead(queryClient, event.conversationId, event.lastReadMessageId)
    }

    const handleConversationChanged = (event: { conversationId?: string }) => {
      debouncedInvalidateConversations()
      if (!event.conversationId) return
      if (event.conversationId === activeConversationIdRef.current) {
        void verifyConversation(event.conversationId, { background: true })
      } else {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.chat.conversation(event.conversationId),
        })
        void queryClient.invalidateQueries({
          queryKey: queryKeys.chat.groupMembers(event.conversationId),
        })
      }
    }
    const handleMemberRemoved = (event: { conversationId: string; userId: string }) => {
      if (event.userId === userIdRef.current) {
        debouncedInvalidateConversations()
        clearRemovedConversation(event.conversationId)
        return
      }
      handleConversationChanged(event)
      removeTypingMember(event.conversationId, event.userId)
    }
    const handleConversationDisbanded = (event: { conversationId: string }) => {
      debouncedInvalidateConversations()
      clearRemovedConversation(event.conversationId)
    }

    // F. Cập nhật cảm xúc tin nhắn (Điểm A)
    const handleMessageReaction = (payload: MessageReactionPayload) => {
      eventsDuringSync
        .get(payload.conversationId)
        ?.reactions.set(payload.messageId, payload.reactions)
      applyRealtimeReaction(queryClient, payload)
    }

    socket.on(REALTIME_EVENTS.MESSAGE_NEW, handleNewMessage)
    socket.on(REALTIME_EVENTS.MESSAGE_CORRELATED, handleMessageCorrelated)
    socket.on(REALTIME_EVENTS.READ_UPDATED, handleReadUpdated)
    socket.on(REALTIME_EVENTS.MESSAGE_UPDATED, handleMessageUpdated)
    socket.on(REALTIME_EVENTS.MESSAGE_REVOKED, handleMessageRevoked)
    socket.on(REALTIME_EVENTS.MESSAGE_HIDDEN, handleMessageHidden)
    socket.on(REALTIME_EVENTS.TYPING, handleTyping)
    socket.on(REALTIME_EVENTS.MESSAGE_REACTION, handleMessageReaction)
    socket.on(REALTIME_EVENTS.CONVERSATION_CREATED, handleConversationChanged)
    socket.on(REALTIME_EVENTS.CONVERSATION_UPDATED, handleConversationChanged)
    socket.on(REALTIME_EVENTS.MEMBER_ADDED, handleConversationChanged)
    socket.on(REALTIME_EVENTS.MEMBER_ROLE_CHANGED, handleConversationChanged)
    socket.on(REALTIME_EVENTS.MEMBER_REMOVED, handleMemberRemoved)
    socket.on(REALTIME_EVENTS.CONVERSATION_DISBANDED, handleConversationDisbanded)

    return () => {
      syncGeneration += 1
      inFlightSync.clear()
      verificationGeneration.current += 1
      verificationAbort.current?.abort()
      verificationAbort.current = null
      retryVerification.current = null
      verifyActiveConversationRef.current = null
      if (conversationsInvalidateTimer.current) {
        clearTimeout(conversationsInvalidateTimer.current)
        conversationsInvalidateTimer.current = null
      }
      timersForEffect.forEach((timer) => clearTimeout(timer))
      timersForEffect.clear()
      setPartnerTypingMap({})
      socket.off(REALTIME_EVENTS.READY, handleReady)
      socket.off(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, handleDisconnect)
      socket.off(SOCKET_LIFECYCLE_EVENTS.CONNECT_ERROR, handleConnectError)
      socket.io.off(SOCKET_LIFECYCLE_EVENTS.RECONNECT_ATTEMPT, handleReconnectAttempt)
      socket.off(REALTIME_EVENTS.MESSAGE_NEW, handleNewMessage)
      socket.off(REALTIME_EVENTS.MESSAGE_CORRELATED, handleMessageCorrelated)
      socket.off(REALTIME_EVENTS.READ_UPDATED, handleReadUpdated)
      socket.off(REALTIME_EVENTS.MESSAGE_UPDATED, handleMessageUpdated)
      socket.off(REALTIME_EVENTS.MESSAGE_REVOKED, handleMessageRevoked)
      socket.off(REALTIME_EVENTS.MESSAGE_HIDDEN, handleMessageHidden)
      socket.off(REALTIME_EVENTS.TYPING, handleTyping)
      socket.off(REALTIME_EVENTS.MESSAGE_REACTION, handleMessageReaction)
      socket.off(REALTIME_EVENTS.CONVERSATION_CREATED, handleConversationChanged)
      socket.off(REALTIME_EVENTS.CONVERSATION_UPDATED, handleConversationChanged)
      socket.off(REALTIME_EVENTS.MEMBER_ADDED, handleConversationChanged)
      socket.off(REALTIME_EVENTS.MEMBER_ROLE_CHANGED, handleConversationChanged)
      socket.off(REALTIME_EVENTS.MEMBER_REMOVED, handleMemberRemoved)
      socket.off(REALTIME_EVENTS.CONVERSATION_DISBANDED, handleConversationDisbanded)
    }
  }, [status, sessionGeneration, queryClient])

  useEffect(() => {
    if (status !== 'authenticated') return
    if (!activeConversationId) {
      return
    }
    verifyActiveConversationRef.current?.(activeConversationId)
  }, [activeConversationId, status, sessionGeneration])

  const visibleConversationAccess = activeConversationId ? conversationAccess : 'allowed'
  const typingUserCount = activeConversationId
    ? (partnerTypingMap[activeConversationId]?.length ?? 0)
    : 0
  const isPartnerTyping = typingUserCount > 0
  return {
    isPartnerTyping,
    typingUserCount,
    typingUserIds: activeConversationId ? (partnerTypingMap[activeConversationId] ?? []) : [],
    connectionStatus,
    conversationAccess: visibleConversationAccess,
    retryConversationAccess: () => retryVerification.current?.(),
  }
}
