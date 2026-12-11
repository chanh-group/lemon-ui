import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  AtIcon as AtData,
  Mail01Icon as MailData,
  UserAdd01Icon as UserPlusData,
  UsersIcon as UsersGroupData,
} from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
const At = createIcon(AtData)
const Mail = createIcon(MailData)
const UserPlus = createIcon(UserPlusData)
const UsersGroup = createIcon(UsersGroupData)
import { conversationPath, ROUTES } from '@/config/constants'
import { toast } from 'sonner'
import {
  useCreateDirectChatMutation,
  useConversationsQuery,
} from '@/features/conversation/hooks/useConversations'
import { useFriendRequests, useFriends } from '@/features/friend/hooks/useFriends'
import { prefetchConversationMessages } from '@/features/messaging/hooks/useMessages'
import type { NewChatPane } from '@/features/friend/types/friend.types'
import { Avatar, SearchBox } from './kit'
import { FriendRowMenu } from './FriendRowMenu'
import { NewChatSection } from './NewChatSection'

/** Màn chính: hành động nhanh + bạn bè + nhóm. */
export function MainPane({
  onOpenPane,
}: {
  onOpenPane: (pane: Exclude<NewChatPane, 'main'>) => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [query, setQuery] = useState('')
  const { data: requests } = useFriendRequests()
  const friendsQuery = useFriends()
  const conversationsQuery = useConversationsQuery()
  const createDirectChat = useCreateDirectChatMutation()
  const [openingUserId, setOpeningUserId] = useState<string | null>(null)
  const openingUserRef = useRef<string | null>(null)
  const requestGeneration = useRef(0)
  const mounted = useRef(false)
  const incoming = requests?.incoming ?? []

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      requestGeneration.current += 1
    }
  }, [])

  const q = query.trim().toLowerCase()
  const friends = useMemo(
    () =>
      (friendsQuery.data ?? []).filter(
        (friend) =>
          !q ||
          friend.name.toLowerCase().includes(q) ||
          friend.username.toLowerCase().includes(q) ||
          friend.email?.toLowerCase().includes(q),
      ),
    [friendsQuery.data, q],
  )
  const groups = useMemo(
    () =>
      (conversationsQuery.data ?? []).filter(
        (conversation) =>
          conversation.isGroup && (!q || conversation.name.toLowerCase().includes(q)),
      ),
    [conversationsQuery.data, q],
  )

  const openMessages = (selectId?: string) => {
    requestGeneration.current += 1
    if (selectId) {
      navigate(conversationPath(selectId))
      return
    }
    navigate(ROUTES.messages, { state: { tab: 'messages' } })
  }

  const openConversationWith = async (friendId: string) => {
    if (openingUserRef.current) return
    openingUserRef.current = friendId
    setOpeningUserId(friendId)
    const generation = ++requestGeneration.current
    try {
      const conversation = await createDirectChat.mutateAsync(friendId)
      if (generation === requestGeneration.current) openMessages(conversation.id)
    } catch (error) {
      if (generation === requestGeneration.current)
        toast.error(error instanceof Error ? error.message : t('common.error'))
    } finally {
      openingUserRef.current = null
      if (mounted.current) setOpeningUserId(null)
    }
  }

  const prefetchTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const handlePrefetchHover = useCallback(
    (conversationId: string) => {
      if (prefetchTimers.current.has(conversationId)) return
      const timer = setTimeout(() => {
        prefetchTimers.current.delete(conversationId)
        void prefetchConversationMessages(queryClient, conversationId)
      }, 100)
      prefetchTimers.current.set(conversationId, timer)
    },
    [queryClient],
  )

  const cancelPrefetchHover = useCallback((conversationId: string) => {
    const timer = prefetchTimers.current.get(conversationId)
    if (timer) {
      clearTimeout(timer)
      prefetchTimers.current.delete(conversationId)
    }
  }, [])

  const handlePrefetchImmediate = useCallback(
    (conversationId: string) => {
      cancelPrefetchHover(conversationId)
      void prefetchConversationMessages(queryClient, conversationId)
    },
    [cancelPrefetchHover, queryClient],
  )

  useEffect(() => {
    const timers = prefetchTimers.current
    return () => {
      timers.forEach((t) => clearTimeout(t))
      timers.clear()
    }
  }, [])

  useEffect(() => {
    if (friendsQuery.isError) toast.error(friendsQuery.error.message)
  }, [friendsQuery.isError, friendsQuery.error])

  useEffect(() => {
    if (conversationsQuery.isError) toast.error(conversationsQuery.error.message)
  }, [conversationsQuery.isError, conversationsQuery.error])

  return (
    <>
      <div className="px-4 pb-3 sm:px-5">
        <SearchBox value={query} onChange={setQuery} hint={t('chat.searchPeopleHint')} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {/* Hành động nhanh */}
        <ul className="flex flex-col gap-0.5">
          {[
            {
              key: 'group',
              icon: UsersGroup,
              label: t('chat.newChatActionGroup'),
              onClick: () => onOpenPane('group'),
            },
            {
              key: 'username',
              icon: At,
              label: t('chat.newChatByUsername'),
              onClick: () => onOpenPane('username'),
            },
            {
              key: 'email',
              icon: Mail,
              label: t('chat.newChatByEmail'),
              onClick: () => onOpenPane('email'),
            },
            {
              key: 'requests',
              icon: UserPlus,
              label: t('chat.friendRequests'),
              onClick: () => onOpenPane('requests'),
              badge: incoming.length,
            },
          ].map(({ key, icon: Icon, label, onClick, badge }) => (
            <li key={key}>
              <button
                type="button"
                onClick={onClick}
                className="chat-item flex w-full items-center gap-3.5 rounded-2xl px-3 py-2.5 text-left transition-all duration-150 hover:translate-x-0.5 hover:bg-muted"
              >
                <span
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-brand-ink"
                  aria-hidden="true"
                >
                  <Icon className="size-5.5" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold text-foreground">{label}</span>
                {badge !== undefined && badge > 0 && (
                  <span className="grid min-w-5 place-items-center rounded-full bg-red-500 px-1.5 text-[11px] leading-5 font-bold text-white shadow-xs">
                    {badge > 9 ? '9+' : badge}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>

        {/* Bạn bè đã kết nối */}
        <NewChatSection
          key={`contacts:${q}`}
          title={t('chat.newChatContacts')}
          items={friends}
          pending={friendsQuery.isPending}
          error={friendsQuery.isError ? t('chat.friendsLoadError') : undefined}
          emptyMessage={t(q ? 'chat.noPeople' : 'chat.newChatNoContacts')}
          renderItem={(friend) => (
            // div role=button vì bên trong có nút menu 3 chấm (không được lồng button trong button)
            <div
              role="button"
              tabIndex={openingUserId ? -1 : 0}
              aria-disabled={
                Boolean(openingUserId) || !friend.relationship?.permissions.sendMessage
              }
              aria-busy={openingUserId === friend.id}
              onClick={() => {
                if (friend.relationship?.permissions.sendMessage)
                  void openConversationWith(friend.id)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  if (friend.relationship?.permissions.sendMessage) openConversationWith(friend.id)
                }
              }}
              className="chat-item group flex w-full cursor-pointer items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-all duration-150 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Avatar name={friend.name} src={friend.avatarUrl} />
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="truncate text-sm font-semibold text-foreground">
                  {friend.name}
                </span>
                <span className="truncate text-xs text-muted-foreground">@{friend.username}</span>
              </span>
              {openingUserId === friend.id && (
                <span role="status" className="text-xs text-muted-foreground">
                  {t('common.loading')}
                </span>
              )}
              <FriendRowMenu
                id={friend.id}
                relationship={friend.relationship}
                name={friend.name}
                onMessage={() => openConversationWith(friend.id)}
              />
            </div>
          )}
        />

        {/* Nhóm của tôi */}
        <NewChatSection
          key={`groups:${q}`}
          title={t('chat.newChatGroups')}
          items={groups}
          pending={conversationsQuery.isPending}
          error={conversationsQuery.isError ? t('chat.conversationsLoadError') : undefined}
          emptyMessage={t(q ? 'chat.noGroups' : 'chat.newChatNoGroups')}
          renderItem={(group) => (
            <button
              type="button"
              onMouseEnter={() => handlePrefetchHover(group.id)}
              onMouseLeave={() => cancelPrefetchHover(group.id)}
              onPointerDown={() => handlePrefetchImmediate(group.id)}
              onFocus={() => handlePrefetchImmediate(group.id)}
              onClick={() => openMessages(group.id)}
              className="chat-item flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-all duration-150 hover:bg-muted"
            >
              <Avatar name={group.name} square />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                {group.name}
              </span>
            </button>
          )}
        />
      </div>
    </>
  )
}
