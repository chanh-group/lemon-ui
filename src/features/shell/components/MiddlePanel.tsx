import {
  Search01Icon as SearchData,
  Search01Icon as SearchXData,
  Edit02Icon as SquarePenData,
  Add01Icon as PlusData,
  ChevronRightIcon as ChevronRightData,
  MultiplicationSignIcon as XData,
} from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
const Search = createIcon(SearchData)
const SearchX = createIcon(SearchXData)
const SquarePen = createIcon(SquarePenData)
const Plus = createIcon(PlusData)
const ChevronRight = createIcon(ChevronRightData)
const X = createIcon(XData)
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { EmptyState } from '@/components/common/EmptyState'
import { UserAvatar } from '@/components/common/UserAvatar'
import { ROUTES } from '@/config/constants'
import { useAuth } from '@/features/auth/api'
import { useFriendRequests } from '@/features/friend/hooks/useFriends'
import { getConversationPreview } from '@/features/conversation/utils/chat.mapper'
import { groupStories } from '@/features/story/utils/storyGroups'
import { STORY_MEDIA_KEY, useStoryMedia } from '@/features/story/hooks/useStories'
import {
  storyDisplayName,
  storyTime,
  parseStoryBackground,
} from '@/features/story/data/storiesData'
import type { ChatTab } from '@/types/common'
import type { Conversation } from '@/features/conversation/types/conversation.types'
import type { StoryEntry } from '@/features/story/types/story.types'
import { prefetchConversationMessages } from '@/features/messaging/hooks/useMessages'

interface MiddlePanelProps {
  tab: ChatTab
  conversations: Conversation[]
  conversationsLoading: boolean
  conversationsError?: string
  onRetryConversations: () => void
  stories: StoryEntry[]
  selectedId: string | null
  activeStoryId?: string | null
  query: string
  onQuery: (q: string) => void
  onSelectConversation: (id: string) => void
  onOpenStory: (story: StoryEntry) => void
  onNewChat?: () => void
}

function ConversationAvatar({
  name,
  avatarUrl,
  online,
  onlineLabel,
  isGroup,
  story,
}: {
  name: string
  avatarUrl?: string | null
  online: boolean
  onlineLabel: string
  isGroup?: boolean
  /** Có story còn hiệu lực 24h → bọc ring quanh avatar (chưa xem: xanh / đã xem: xám). */
  story?: StoryEntry
}) {
  return (
    <span className="relative shrink-0">
      <UserAvatar
        size={44}
        name={name}
        src={avatarUrl}
        square={isGroup}
        className={cn(
          // Có story: bọc vòng kiểu Messenger (xanh chưa xem / xám đã xem)
          story
            ? story.viewed
              ? 'ring-2 ring-border ring-offset-2 ring-offset-card'
              : 'chat-story-ring'
            : 'ring-1 ring-border',
        )}
      />
      {online && (
        <span
          className="absolute right-0 bottom-0 size-3 rounded-full bg-success ring-2 ring-card"
          title={onlineLabel}
          aria-hidden="true"
        />
      )}
    </span>
  )
}

export function MiddlePanel({
  tab,
  conversations,
  conversationsLoading,
  conversationsError,
  onRetryConversations,
  stories,
  selectedId,
  activeStoryId,
  query,
  onQuery,
  onSelectConversation,
  onOpenStory,
  onNewChat,
}: MiddlePanelProps) {
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const resultCount =
    tab === 'messages' ? conversations.length : stories.filter((s) => !s.mine).length
  const meta: Record<ChatTab, { title: string; searchHint: string }> = {
    messages: { title: t('chat.messages'), searchHint: t('chat.searchConversations') },
    calls: { title: t('chat.calls'), searchHint: t('chat.searchCalls') },
    stories: { title: t('chat.stories'), searchHint: t('chat.searchFriends') },
  }
  const activeMeta = meta[tab]
  // Badge trên nút soạn tin = số lời mời kết bạn NHẬN VỀ (lời đi không tính)
  const requestsQuery = useFriendRequests()
  const { data: requests } = requestsQuery
  useEffect(() => {
    if (requestsQuery.isError) {
      toast.error(
        requestsQuery.error instanceof Error
          ? requestsQuery.error.message
          : t('chat.friendRequestsLoadError'),
      )
    }
  }, [requestsQuery.isError, requestsQuery.error, t])
  const incomingRequests = requests?.incoming?.length ?? 0
  const storyByAuthor = useMemo(() => {
    const result = new Map<string, StoryEntry>()
    for (const story of stories) {
      if (story.mine || !story.authorId) continue
      const current = result.get(story.authorId)
      if (!current || (current.viewed && !story.viewed)) result.set(story.authorId, story)
    }
    return result
  }, [stories])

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

  return (
    <section
      aria-label={activeMeta.title}
      className="flex min-h-0 w-full flex-col border-r border-border bg-card md:w-88 md:shrink-0 lg:w-100"
    >
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <h1 className="text-xl font-bold tracking-tight text-foreground">{activeMeta.title}</h1>
        <div className="flex items-center gap-1">
          {tab === 'stories' ? (
            // Tab Stories: thay nút soạn tin bằng nút "+" → route /stories/create
            <button
              type="button"
              aria-label={t('chat.createStoryTitle')}
              title={t('chat.createStoryTitle')}
              onClick={() => navigate(ROUTES.storiesCreate)}
              className="grid size-11 min-h-11 min-w-11 place-items-center rounded-xl text-brand-ink transition-colors duration-150 hover:bg-muted"
            >
              <Plus className="size-5.5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              aria-label={
                incomingRequests > 0
                  ? `${t('chat.newMessage')}, ${t('chat.friendRequestCount', { count: incomingRequests })}`
                  : t('chat.newMessage')
              }
              title={
                incomingRequests > 0
                  ? `${t('chat.newMessage')} (${t('chat.friendRequestCount', { count: incomingRequests })})`
                  : t('chat.newMessage')
              }
              onClick={onNewChat}
              className="relative grid size-11 min-h-11 min-w-11 place-items-center rounded-xl text-brand-ink transition-colors duration-150 hover:bg-muted"
            >
              <SquarePen className="size-5.5" aria-hidden="true" />
              {incomingRequests > 0 && (
                <span
                  key={incomingRequests}
                  className="animate-badge-pop absolute -top-0.5 right-0 grid min-w-4.5 place-items-center rounded-full bg-red-500 px-1 text-[10px] leading-4 font-bold text-white ring-2 ring-card shadow-xs transition-transform duration-200"
                  aria-hidden="true"
                >
                  {incomingRequests > 9 ? '9+' : incomingRequests}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      <div className="px-4 pb-2">
        <label className="chat-search group flex items-center gap-2 rounded-full border border-border bg-muted px-3.5 py-2 transition-all duration-150 focus-within:border-ring focus-within:bg-card">
          <Search
            className="size-4.5 shrink-0 text-muted-foreground transition-colors group-focus-within:text-brand-ink"
            aria-hidden="true"
          />
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={activeMeta.searchHint}
            aria-label={activeMeta.searchHint}
            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQuery('')}
              aria-label={t('chat.clearSearch')}
              className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-border hover:text-foreground"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </label>
        {query.trim() && (
          <p aria-live="polite" className="px-1 pt-1.5 text-xs text-muted-foreground">
            {t('chat.resultsCount', { count: resultCount })}
          </p>
        )}
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
        role="list"
        aria-label={activeMeta.title}
      >
        {tab === 'messages' && (
          <>
            {conversationsLoading ? (
              <p className="px-4 py-5 text-sm text-muted-foreground">{t('common.loading')}</p>
            ) : conversationsError ? (
              <div className="px-4 py-5 text-sm">
                <p className="font-semibold text-destructive">{t('chat.conversationsLoadError')}</p>
                <p className="mt-1 text-muted-foreground">{conversationsError}</p>
                <button
                  type="button"
                  onClick={onRetryConversations}
                  className="mt-3 font-semibold text-brand-ink hover:underline"
                >
                  {t('common.retry')}
                </button>
              </div>
            ) : conversations.length === 0 ? (
              <div className="px-2 pt-4">
                <EmptyState
                  title={query ? t('chat.noResults') : t('chat.noConversations')}
                  message={query ? t('chat.noResultsFor', { query }) : t('chat.startFirst')}
                />
                {query && (
                  <SearchX
                    className="mx-auto mt-2 size-6 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
              </div>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {conversations.map((c) => {
                  const isActive = c.id === selectedId
                  const contactStory =
                    !c.isGroup && c.partnerId ? storyByAuthor.get(c.partnerId) : undefined
                  const {
                    text: previewText,
                    isBold,
                    showBlueDot,
                  } = getConversationPreview({
                    conversation: c,
                    currentUserId: user?.id,
                    lang: i18n.language,
                    t,
                  })
                  return (
                    <li key={c.id} className="relative">
                      <button
                        type="button"
                        aria-current={isActive ? 'true' : undefined}
                        onMouseEnter={() => handlePrefetchHover(c.id)}
                        onMouseLeave={() => cancelPrefetchHover(c.id)}
                        onPointerDown={() => handlePrefetchImmediate(c.id)}
                        onFocus={() => handlePrefetchImmediate(c.id)}
                        onClick={() => onSelectConversation(c.id)}
                        aria-label={`${c.name}${c.unread > 0 ? `, ${t('chat.unreadCount', { count: c.unread })}` : ''}`}
                        className={cn(
                          'chat-item group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-all duration-150',
                          isActive ? 'bg-secondary' : 'hover:translate-x-0.5 hover:bg-muted',
                        )}
                      >
                        <ConversationAvatar
                          name={c.name}
                          avatarUrl={c.partnerAvatar}
                          online={c.online}
                          onlineLabel={t('chat.online')}
                          isGroup={c.isGroup}
                          story={contactStory}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-foreground">
                              {c.name}
                            </span>
                            <span
                              className={cn(
                                'shrink-0 text-[11px]',
                                isBold ? 'font-semibold text-foreground' : 'text-muted-foreground',
                              )}
                            >
                              {c.time}
                            </span>
                          </span>
                          <span className="mt-0.5 flex items-center justify-between gap-2">
                            <span
                              className={cn(
                                'truncate text-[13px]',
                                isBold ? 'font-semibold text-foreground' : 'text-muted-foreground',
                              )}
                            >
                              {previewText}
                            </span>
                            {showBlueDot && (
                              <span
                                aria-hidden="true"
                                className="size-2.5 shrink-0 rounded-full bg-blue-500"
                              />
                            )}
                          </span>
                        </span>
                      </button>
                      {contactStory && (
                        <button
                          type="button"
                          aria-label={t('chat.viewStoryOf', { name: c.name })}
                          title={t('chat.viewStoryOf', { name: c.name })}
                          onClick={() => onOpenStory(contactStory)}
                          className="absolute top-1/2 left-3 z-10 size-11 -translate-y-1/2 rounded-full transition-transform duration-150 hover:scale-105 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}

        {tab === 'stories' && (
          <StoriesTab
            stories={stories}
            activeStoryId={activeStoryId}
            onOpenStory={onOpenStory}
            onOpenCreate={() => navigate(ROUTES.storiesCreate)}
          />
        )}
      </div>
    </section>
  )
}

interface StoriesTabProps {
  stories: StoryEntry[]
  activeStoryId?: string | null
  onOpenStory: (story: StoryEntry) => void
  onOpenCreate: () => void
}

const MAX_STORY_MEDIA_RETRIES = 2

interface MyStoryCardProps {
  item: StoryEntry
  isSelected: boolean
  scrollRoot: HTMLDivElement | null
  onOpenStory: (story: StoryEntry) => void
}

function MyStoryCard({ item, isSelected, scrollRoot, onOpenStory }: MyStoryCardProps) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const cardRef = useRef<HTMLButtonElement>(null)
  const isText = item.kind !== 'MEDIA' && item.kind !== 'media'
  const [inView, setInView] = useState(
    () => isText || Boolean(item.mediaUrl) || typeof IntersectionObserver === 'undefined',
  )
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    if (isText || item.mediaUrl || inView) return
    const node = cardRef.current
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true)
          observer.disconnect()
        }
      },
      { root: scrollRoot, rootMargin: '80px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [inView, isText, item.mediaUrl, scrollRoot])

  const media = useStoryMedia(item, { enabled: !isText && inView })
  const mediaUrl = item.mediaUrl || media.data
  const mediaFailed = !isText && (media.isError || (Boolean(mediaUrl) && failedUrl === mediaUrl))
  const canRetry = !item.mediaUrl && retryCount < MAX_STORY_MEDIA_RETRIES
  const { gradientClass } = parseStoryBackground(item.background)

  const handleMediaError = () => {
    if (mediaUrl) setFailedUrl(mediaUrl)
    // Đánh dấu cache stale (không tự refetch lặp) để khi mở viewer hoặc bấm thử lại sẽ lấy URL mới.
    void queryClient.invalidateQueries({ queryKey: STORY_MEDIA_KEY(item.id), refetchType: 'none' })
  }

  const handleRetry = () => {
    if (!canRetry) return
    setRetryCount((count) => count + 1)
    setFailedUrl(null)
    void media.refetch()
  }

  return (
    <div className="relative shrink-0">
      <button
        ref={cardRef}
        type="button"
        onClick={() => onOpenStory(item)}
        aria-label={item.caption || storyDisplayName(item, t)}
        className={cn(
          'group relative flex aspect-[9/16] w-16 shrink-0 flex-col justify-end overflow-hidden rounded-xl border text-left transition-transform duration-150 hover:scale-[1.03]',
          isSelected ? 'border-primary ring-2 ring-primary/40' : 'border-border',
          isText ? cn('bg-linear-to-br', gradientClass) : 'bg-muted',
        )}
      >
        {!isText &&
          (mediaFailed ? (
            <span
              role="alert"
              aria-label={t('chat.storyMediaError')}
              className="absolute inset-0 flex flex-col items-center justify-center bg-muted/95 px-1 text-center text-[10px] font-semibold text-destructive"
            >
              <span aria-hidden="true" className="text-sm leading-none">
                !
              </span>
            </span>
          ) : mediaUrl ? (
            item.mediaType === 'video' ? (
              <video
                src={mediaUrl}
                muted
                playsInline
                preload="metadata"
                onError={handleMediaError}
                className="absolute inset-0 size-full object-cover"
              />
            ) : (
              <img
                src={mediaUrl}
                alt=""
                loading="lazy"
                onError={handleMediaError}
                className="absolute inset-0 size-full object-cover"
              />
            )
          ) : (
            <span
              aria-hidden="true"
              className={cn('absolute inset-0 bg-muted', media.isPending && 'animate-pulse')}
            />
          ))}
        {!isText && !mediaFailed && item.mediaType === 'video' && (
          <span
            aria-hidden="true"
            className="absolute top-1 right-1 z-10 grid size-4 place-items-center rounded-full bg-black/55 text-[8px] text-white"
          >
            ▶
          </span>
        )}
        {isText && (
          <span className="line-clamp-3 px-1.5 text-center text-[10px] font-bold leading-tight text-white drop-shadow-sm">
            {item.caption || t('chat.unnamedStory')}
          </span>
        )}
        <span className="relative z-10 mt-auto truncate bg-gradient-to-t from-black/65 to-transparent px-1.5 pt-3 pb-1 text-[9px] font-medium text-white">
          {storyTime(item, t('chat.now'), i18n.resolvedLanguage || 'vi')}
        </span>
      </button>
      {mediaFailed && canRetry && (
        <button
          type="button"
          onClick={handleRetry}
          aria-label={t('chat.tryAgain')}
          title={t('chat.tryAgain')}
          className="absolute top-1 right-1 z-20 rounded-full bg-background/90 px-1.5 py-0.5 text-[9px] font-semibold text-foreground shadow-xs ring-1 ring-border hover:bg-muted"
        >
          ↻
        </button>
      )}
    </div>
  )
}

/** Tab Stories — danh sách DỌC kiểu Messenger/FB: "Tin của bạn" (kèm thẻ xem nhanh) + tin của bạn bè. */
function StoriesTab({ stories, activeStoryId, onOpenStory, onOpenCreate }: StoriesTabProps) {
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const [stripEl, setStripEl] = useState<HTMLDivElement | null>(null)
  const userName = user?.fullName ?? user?.username ?? 'Lemon User'
  const myStoryGroups = groupStories(stories.filter((s) => s.mine))
  const myGroup = myStoryGroups[0]
  const myStory = myGroup?.displayStory
  const friendStories = groupStories(stories.filter((s) => !s.mine))

  return (
    <ul className="flex flex-col gap-0.5">
      {/* Hàng "Tin của bạn" */}
      <li className="relative">
        <button
          type="button"
          onClick={() => (myGroup ? onOpenStory(myGroup.startStory) : onOpenCreate())}
          aria-label={myStory ? t('chat.yourStory') : t('chat.createStoryTitle')}
          className={cn(
            'chat-item group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 pr-13 text-left transition-all duration-150',
            myGroup && myGroup.stories.some((item) => item.id === activeStoryId)
              ? 'bg-muted ring-1 ring-border shadow-xs'
              : 'hover:translate-x-0.5 hover:bg-muted',
          )}
        >
          <UserAvatar
            size={44}
            name={userName}
            src={user?.avatarUrl}
            className={cn(myGroup && 'chat-story-ring')}
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-sm font-bold text-foreground">
              <span className="truncate">{t('chat.myStories')}</span>
              {myGroup && myGroup.count > 0 && (
                <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {t('chat.storyCount', { count: myGroup.count })}
                </span>
              )}
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {myStory
                ? storyTime(myStory, t('chat.now'), i18n.resolvedLanguage || 'vi')
                : t('chat.yourStoryHint')}
            </span>
          </span>
        </button>
        {/* Nút + tạo tin nhanh */}
        <button
          type="button"
          aria-label={t('chat.createStoryTitle')}
          title={t('chat.createStoryTitle')}
          onClick={onOpenCreate}
          className="absolute top-1/2 right-3 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-muted text-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
        >
          <Plus className="size-4" aria-hidden="true" />
        </button>
      </li>

      {/* Xem nhanh các tin của bạn vừa đăng */}
      {myGroup && myGroup.stories.length > 0 && (
        <li className="px-3 pt-1 pb-2">
          <div
            ref={setStripEl}
            aria-label={t('chat.yourStory')}
            className="flex gap-2 overflow-x-auto pb-1"
          >
            {myGroup.stories.map((item) => (
              <MyStoryCard
                key={item.id}
                item={item}
                isSelected={item.id === activeStoryId}
                scrollRoot={stripEl}
                onOpenStory={onOpenStory}
              />
            ))}
            <button
              type="button"
              onClick={onOpenCreate}
              aria-label={t('chat.createStoryTitle')}
              className="flex aspect-[9/16] w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-border bg-muted/40 text-muted-foreground transition-colors hover:border-primary/60 hover:bg-muted hover:text-foreground"
            >
              <Plus className="size-4" aria-hidden="true" />
              <span className="text-[10px] font-medium">{t('chat.addStoryShort')}</span>
            </button>
          </div>
        </li>
      )}

      {/* Tin của bạn bè — từng hàng dọc */}
      {friendStories.length === 0 ? (
        myGroup ? (
          <li className="px-4 pt-3 pb-2">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {t('chat.friendStories')}
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">{t('chat.storiesEmpty')}</p>
          </li>
        ) : (
          <li className="px-2 pt-6">
            <EmptyState title={t('chat.noStories')} message={t('chat.storiesEmpty')} />
          </li>
        )
      ) : (
        <>
          <li className="px-4 pt-2 pb-1">
            <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {t('chat.friendStories')}
            </p>
          </li>
          {friendStories.map((group) => {
            const s = group.startStory
            const preview = group.displayStory
            const isSelected = group.stories.some((item) => item.id === activeStoryId)
            return (
              <li key={preview.id}>
                <button
                  type="button"
                  onClick={() => onOpenStory(s)}
                  aria-label={`${t('chat.storyOf', { name: preview.name })}, ${storyTime(preview, t('chat.now'), i18n.resolvedLanguage || 'vi')}`}
                  className={cn(
                    'chat-item group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-all duration-150',
                    isSelected
                      ? 'bg-muted ring-1 ring-border shadow-xs'
                      : 'hover:translate-x-0.5 hover:bg-muted',
                  )}
                >
                  <UserAvatar
                    size={44}
                    name={preview.name}
                    src={preview.authorAvatar}
                    className={cn(
                      group.viewed
                        ? 'ring-2 ring-border ring-offset-2 ring-offset-card'
                        : 'chat-story-ring',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-foreground">
                        {storyDisplayName(preview, t)}
                      </span>
                      {group.count > 1 && (
                        <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          {t('chat.storyCount', { count: group.count })}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {storyTime(preview, t('chat.now'), i18n.resolvedLanguage || 'vi')}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </>
      )}
    </ul>
  )
}
