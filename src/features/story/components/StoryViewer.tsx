import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  Pause,
  Play,
  Trash2,
  Pencil,
  X,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  parseStoryBackground,
  STORY_TEXT_SAFE_AREA_CLASS,
  storyDisplayName,
  storyTime,
  storyTextPositionStyle,
} from '@/features/story/data/storiesData'
import { getStoryById } from '@/features/story/api/stories.api'
import { MESSAGE_MAX_BODY_LENGTH, STORY_MAX_CAPTION_LENGTH } from '@/config/constants'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import {
  getMessageLengthState,
  isMessageWithinLimit,
} from '@/features/messaging/utils/messageLength'
import {
  STORY_MEDIA_KEY,
  useDeleteStory,
  useLikeStory,
  useReactStory,
  useReplyStory,
  useStoryMedia,
  useStoryReactions,
  useStoryViews,
  useUnlikeStory,
  useUnreactStory,
  useUpdateStory,
  useViewStory,
} from '../hooks/useStories'
import type { StoryEntry, StoryReactionType } from '@/features/story/types/story.types'

interface StoryViewerProps {
  story: StoryEntry
  stories?: StoryEntry[]
  embedded?: boolean
  onSelectStory?: (story: StoryEntry) => void
  onClose: () => void
  onReplySent?: (story: StoryEntry, text: string) => void
}

const reactions: StoryReactionType[] = ['👍', '❤️', '🥰', '😆', '😮', '😢', '😡']

type ReactionState = {
  reaction: string | null
  kind: 'LIKE' | 'REACTION' | null
  pending: boolean
  token: symbol
}
const reactionKey = (storyId: string, generation: number) =>
  ['story-viewer-reaction', generation, storyId] as const

const MAX_STORY_MEDIA_RETRIES = 2

export function StoryViewer({
  story,
  stories = [],
  embedded = false,
  onSelectStory,
  onClose,
  onReplySent,
}: StoryViewerProps) {
  const { t, i18n } = useTranslation()
  const [progress, setProgress] = useState(0)
  const [paused, setPaused] = useState(false)
  const [muted, setMuted] = useState(true)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [caption, setCaption] = useState(story.caption ?? '')
  const [allowReplies, setAllowReplies] = useState(story.allowReplies !== false)
  const [allowReactions, setAllowReactions] = useState(story.allowReactions !== false)
  // Bản nháp riêng cho dialog sửa: đóng dialog không làm đổi nội dung đang hiển thị.
  const [editCaption, setEditCaption] = useState('')
  const [editAllowReplies, setEditAllowReplies] = useState(true)
  const [editAllowReactions, setEditAllowReactions] = useState(true)
  const [showViews, setShowViews] = useState(false)
  const [viewerTab, setViewerTab] = useState<'views' | 'reactions'>('views')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [failedMediaUrl, setFailedMediaUrl] = useState<string | null>(null)
  const [loadedMediaUrl, setLoadedMediaUrl] = useState<string | null>(null)
  const [mediaRetryCount, setMediaRetryCount] = useState(0)
  const [retryingMedia, setRetryingMedia] = useState(false)
  const replyLength = getMessageLengthState(draft.trim())
  const videoRef = useRef<HTMLVideoElement>(null)
  const mediaRetryInFlight = useRef(false)
  const storySession = useRef({ id: story.id, token: 0 })
  useLayoutEffect(() => {
    if (storySession.current.id !== story.id)
      storySession.current = { id: story.id, token: storySession.current.token + 1 }
  }, [story.id])
  const queryClient = useQueryClient()
  const generation = useAuthStore((state) => state.generation)
  const authStatus = useAuthStore((state) => state.status)
  const reactionQuery = useQuery<ReactionState | null>({
    queryKey: reactionKey(story.id, generation),
    queryFn: async () => null,
    enabled: false,
  })
  const items = stories.length ? stories : [story]
  const index = items.findIndex((item) => item.id === story.id)
  const sameAuthor = items.filter((item) =>
    story.authorId ? item.authorId === story.authorId : item.id === story.id,
  )
  const media = useStoryMedia(story)
  const mediaUrl = story.mediaUrl || media.data
  const views = useStoryViews(
    story.mine && showViews && viewerTab === 'views' ? story.id : undefined,
  )
  const storyReactions = useStoryReactions(story.mine && !story.archived ? story.id : undefined)
  const view = useViewStory()
  const react = useReactStory()
  const unreact = useUnreactStory()
  const like = useLikeStory()
  const unlike = useUnlikeStory()
  const reply = useReplyStory()
  const update = useUpdateStory()
  const remove = useDeleteStory()
  const reactionState = reactionQuery.data
  const reactionPending = reactionState?.pending ?? false
  const reaction = reactionState ? reactionState.reaction : (story.viewerReaction ?? null)
  const isVideo = story.mediaType === 'video'
  const isMedia = story.kind === 'MEDIA' || story.kind === 'media' || Boolean(story.mediaUrl)
  const stopped = paused || editing || showViews || confirmDelete || Boolean(draft)

  const hasNext = Boolean(onSelectStory && index >= 0 && index < items.length - 1)
  const hasPrevious = Boolean(onSelectStory && index > 0)
  const next = () => {
    if (index >= 0 && index < items.length - 1 && onSelectStory) onSelectStory(items[index + 1])
    else onClose()
  }
  const previous = () => {
    if (index > 0 && onSelectStory) onSelectStory(items[index - 1])
  }

  useEffect(() => {
    setProgress(0)
    setPaused(false)
    setDraft('')
    setEditing(false)
    setShowViews(false)
    setViewerTab('views')
    setCaption(story.caption ?? '')
    setAllowReplies(story.allowReplies !== false)
    setAllowReactions(story.allowReactions !== false)
    setFailedMediaUrl(null)
    setLoadedMediaUrl(null)
    setMediaRetryCount(0)
    mediaRetryInFlight.current = false
    setRetryingMedia(false)
    if (!story.mine && !story.viewed) view.mutate(story.id)
    // Reset for each selected story, not for query refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [story.id])

  useEffect(() => {
    if (!isMedia) return
    setProgress(0)
    setLoadedMediaUrl(null)
    setPaused(true)
  }, [isMedia, mediaUrl, story.id])

  useEffect(() => {
    if (authStatus === 'anonymous') return
    const refresh = () => {
      const key = reactionKey(story.id, generation)
      const current = queryClient.getQueryData<ReactionState | null>(key)
      if (current?.pending) return
      const token = Symbol()
      queryClient.setQueryData<ReactionState>(key, {
        reaction: current ? current.reaction : (story.viewerReaction ?? null),
        kind: current ? current.kind : (story.myReactionKind ?? null),
        pending: false,
        token,
      })
      const query = queryClient.getQueryCache().find({ queryKey: key, exact: true })
      void getStoryById(story.id).then(
        (latest) => {
          if (
            generation !== useAuthStore.getState().generation ||
            queryClient.getQueryCache().find({ queryKey: key, exact: true }) !== query
          )
            return
          queryClient.setQueryData<ReactionState | null>(key, (entry) =>
            entry?.token === token && !entry.pending
              ? {
                  ...entry,
                  reaction: latest.viewerReaction ?? null,
                  kind: latest.myReactionKind ?? null,
                }
              : entry,
          )
        },
        () => {},
      )
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [queryClient, generation, authStatus, story.id, story.viewerReaction, story.myReactionKind])

  useEffect(() => {
    if (stopped || isVideo || (isMedia && (!mediaUrl || loadedMediaUrl !== mediaUrl))) return
    // Images advance 1%/100ms (10s), text stories 2% (5s).
    const timer = window.setInterval(
      () => setProgress((value) => Math.min(100, value + (isMedia ? 1 : 2))),
      100,
    )
    return () => window.clearInterval(timer)
  }, [stopped, isVideo, isMedia, story.id, mediaUrl, loadedMediaUrl])
  useEffect(() => {
    if (progress >= 100 && (!isMedia || loadedMediaUrl === mediaUrl)) next()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, isMedia, loadedMediaUrl, mediaUrl])
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (stopped) video.pause()
    else void video.play().catch(() => setPaused(true))
  }, [stopped, mediaUrl, story.id])
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        editing ||
        showViews ||
        confirmDelete
      )
        return
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowLeft') previous()
      if (event.key === 'ArrowRight' && hasNext) next()
      if (event.key === ' ') {
        event.preventDefault()
        setPaused((value) => !value)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  async function toggleReaction(emoji: StoryReactionType) {
    const selectedStoryId = story.id
    const key = reactionKey(selectedStoryId, generation)
    const existing = queryClient.getQueryData<ReactionState | null>(key)
    if (existing?.pending) return
    const previousReaction = existing ? existing.reaction : (story.viewerReaction ?? null)
    const previousKind = existing ? existing.kind : (story.myReactionKind ?? null)
    const removing = previousReaction === emoji
    const token = Symbol()
    const next: ReactionState = {
      reaction: removing ? null : emoji,
      kind: removing ? null : emoji === '❤️' ? 'LIKE' : 'REACTION',
      pending: true,
      token,
    }
    queryClient.setQueryData(key, next)
    const query = queryClient.getQueryCache().find({ queryKey: key, exact: true })
    const update = (value: Partial<ReactionState>) => {
      if (
        generation !== useAuthStore.getState().generation ||
        queryClient.getQueryCache().find({ queryKey: key, exact: true }) !== query
      )
        return
      queryClient.setQueryData<ReactionState | null>(key, (current) =>
        current?.token === token ? { ...current, ...value } : current,
      )
    }
    try {
      if (removing) {
        if (previousKind === 'LIKE')
          await unlike.mutateAsync({ storyId: selectedStoryId, generation })
        else await unreact.mutateAsync({ storyId: selectedStoryId, generation })
      } else if (emoji === '❤️') {
        await like.mutateAsync({ storyId: selectedStoryId, generation })
      } else {
        await react.mutateAsync({ storyId: selectedStoryId, reaction: emoji, generation })
      }
    } catch {
      if (generation !== useAuthStore.getState().generation) return
      update({ reaction: previousReaction, kind: previousKind })
      toast.error(
        t('chat.storyReactionUncertain', {
          defaultValue: 'Không thể xác nhận cảm xúc. Hãy kiểm tra lại sau.',
        }),
      )
    }
    if (
      generation !== useAuthStore.getState().generation ||
      queryClient.getQueryCache().find({ queryKey: key, exact: true }) !== query
    )
      return
    try {
      const latest = await getStoryById(selectedStoryId)
      update({ reaction: latest.viewerReaction ?? null, kind: latest.myReactionKind ?? null })
    } catch {
      // Retain the last known value if the follow-up read fails.
    } finally {
      update({ pending: false })
    }
  }
  async function sendReply(event: React.FormEvent) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || reply.isPending || !isMessageWithinLimit(text)) return
    try {
      await reply.mutateAsync({ storyId: story.id, payload: { content: text } })
      setDraft('')
      onReplySent?.(story, text)
      toast.success(t('chat.replyStorySuccess'))
    } catch {
      toast.error(t('chat.replyStoryError'))
    }
  }
  function openEdit() {
    setEditCaption(caption)
    setEditAllowReplies(allowReplies)
    setEditAllowReactions(allowReactions)
    setEditing(true)
  }
  async function saveEdit() {
    if (story.kind === 'TEXT' && !editCaption.trim()) return
    try {
      await update.mutateAsync({
        id: story.id,
        payload: {
          caption: editCaption.trim(),
          allowReplies: editAllowReplies,
          allowReactions: editAllowReactions,
        },
      })
      setCaption(editCaption.trim())
      setAllowReplies(editAllowReplies)
      setAllowReactions(editAllowReactions)
      setEditing(false)
      toast.success(t('chat.storySaved', { defaultValue: 'Đã cập nhật tin' }))
    } catch {
      toast.error(
        t('chat.storyActionError', {
          defaultValue: 'Không thể thực hiện thao tác. Vui lòng thử lại.',
        }),
      )
    }
  }
  async function deleteCurrent() {
    try {
      await remove.mutateAsync(story.id)
      setConfirmDelete(false)
      onClose()
      toast.success(t('chat.storyDeleted', { defaultValue: 'Đã xóa tin' }))
    } catch {
      toast.error(
        t('chat.storyActionError', {
          defaultValue: 'Không thể thực hiện thao tác. Vui lòng thử lại.',
        }),
      )
    }
  }

  const name = storyDisplayName(story, t)
  const actionClass =
    'grid size-10 place-items-center rounded-full bg-background/75 text-foreground shadow-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring'
  return (
    <div
      role={embedded ? undefined : 'dialog'}
      aria-modal={embedded ? undefined : true}
      aria-label={embedded ? undefined : name}
      className={cn(
        'z-40 flex min-h-0 w-full items-center justify-center bg-background text-foreground [container-type:size]',
        embedded ? 'relative h-full' : 'fixed inset-0',
      )}
    >
      <button
        type="button"
        onClick={onClose}
        className="absolute left-3 top-3 z-20 grid size-10 place-items-center rounded-full bg-muted text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={t('common.close', { defaultValue: 'Đóng' })}
      >
        <X size={20} />
      </button>
      {hasPrevious && (
        <button
          type="button"
          onClick={previous}
          className="absolute left-3 top-1/2 z-20 hidden size-10 place-items-center rounded-full bg-muted text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring md:grid"
          aria-label={t('chat.previousStory', { defaultValue: 'Tin trước' })}
        >
          <ArrowLeft size={20} />
        </button>
      )}
      <section
        className="relative flex aspect-[9/16] w-[min(100%,460px,56.25cqh)] shrink-0 flex-col overflow-hidden bg-card shadow-2xl sm:rounded-2xl"
        aria-label={name}
      >
        <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
          {isMedia ? (
            media.isError || (Boolean(mediaUrl) && failedMediaUrl === mediaUrl) ? (
              <div
                role="alert"
                className="relative z-20 flex flex-col items-center gap-3 px-6 text-center text-sm"
              >
                <p>{t('chat.storyMediaError', { defaultValue: 'Không thể tải nội dung tin' })}</p>
                {!story.mediaUrl && mediaRetryCount < MAX_STORY_MEDIA_RETRIES && (
                  <button
                    type="button"
                    disabled={retryingMedia}
                    onClick={async () => {
                      if (mediaRetryInFlight.current) return
                      mediaRetryInFlight.current = true
                      setRetryingMedia(true)
                      const sessionToken = storySession.current.token
                      setMediaRetryCount((count) => count + 1)
                      setProgress(0)
                      setLoadedMediaUrl(null)
                      setPaused(true)
                      try {
                        const result = await media.refetch()
                        if (storySession.current.token !== sessionToken) return
                        if (!result.isError && result.data) setFailedMediaUrl(null)
                      } catch {
                        // A failed retry leaves the current media error visible.
                      } finally {
                        if (storySession.current.token === sessionToken) {
                          mediaRetryInFlight.current = false
                          setRetryingMedia(false)
                        }
                      }
                    }}
                    className="rounded-full bg-muted px-4 py-1.5 text-xs font-semibold text-foreground hover:bg-accent"
                  >
                    {t('chat.tryAgain', { defaultValue: 'Thử lại' })}
                  </button>
                )}
              </div>
            ) : mediaUrl ? (
              isVideo ? (
                <video
                  key={`${mediaUrl}-${mediaRetryCount}`}
                  ref={videoRef}
                  src={mediaUrl}
                  playsInline
                  autoPlay
                  muted={muted}
                  className="h-full w-full object-contain"
                  onLoadedData={() => {
                    setLoadedMediaUrl(mediaUrl)
                    setFailedMediaUrl(null)
                    setPaused(false)
                  }}
                  onTimeUpdate={(e) => {
                    const v = e.currentTarget
                    if (Number.isFinite(v.duration) && v.duration > 0)
                      setProgress((v.currentTime / v.duration) * 100)
                  }}
                  onEnded={() => setProgress(100)}
                  onError={() => {
                    setPaused(true)
                    setProgress(0)
                    setLoadedMediaUrl(null)
                    setFailedMediaUrl(mediaUrl)
                    void queryClient.invalidateQueries({
                      queryKey: STORY_MEDIA_KEY(story.id),
                      refetchType: 'none',
                    })
                  }}
                />
              ) : (
                <img
                  key={`${mediaUrl}-${mediaRetryCount}`}
                  src={mediaUrl}
                  alt={story.caption || name}
                  className="h-full w-full object-contain"
                  onLoad={() => {
                    setLoadedMediaUrl(mediaUrl)
                    setFailedMediaUrl(null)
                    setPaused(false)
                  }}
                  onError={() => {
                    setPaused(true)
                    setProgress(0)
                    setLoadedMediaUrl(null)
                    setFailedMediaUrl(mediaUrl)
                    void queryClient.invalidateQueries({
                      queryKey: STORY_MEDIA_KEY(story.id),
                      refetchType: 'none',
                    })
                  }}
                />
              )
            ) : (
              <p role="status" className="px-6 text-center text-sm">
                {t('chat.pending')}
              </p>
            )
          ) : (
            (() => {
              const { gradientClass, position } = parseStoryBackground(story.background)
              return (
                <div
                  className={cn(
                    'relative h-full w-full overflow-hidden bg-linear-to-br text-center',
                    gradientClass,
                  )}
                >
                  <div className={STORY_TEXT_SAFE_AREA_CLASS}>
                    <p
                      style={storyTextPositionStyle(position)}
                      className="absolute max-h-full w-max max-w-full overflow-y-auto whitespace-pre-wrap break-words px-1 text-center text-xl font-bold text-white drop-shadow-md sm:text-2xl"
                    >
                      {caption}
                    </p>
                  </div>
                </div>
              )
            })()
          )}
        </div>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-background/65 via-transparent to-background/75" />
        <header className="relative z-10 p-3">
          <div className="mb-3 flex gap-1">
            {sameAuthor.map((item) => (
              <div key={item.id} className="h-1 flex-1 overflow-hidden rounded-full bg-muted/70">
                <div
                  className="h-full bg-primary"
                  style={{
                    width:
                      item.id === story.id
                        ? `${progress}%`
                        : items.indexOf(item) < index
                          ? '100%'
                          : '0%',
                  }}
                />
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <UserAvatar name={name} src={story.authorAvatar} className="size-10" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold">{name}</p>
              <p className="text-xs text-muted-foreground">
                {storyTime(story, t('chat.now'), i18n.resolvedLanguage || 'vi')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPaused(!paused)}
              className={actionClass}
              aria-label={
                paused
                  ? t('chat.play', { defaultValue: 'Phát' })
                  : t('chat.pause', { defaultValue: 'Tạm dừng' })
              }
            >
              {paused ? <Play size={18} /> : <Pause size={18} />}
            </button>
            {isVideo && (
              <button
                type="button"
                onClick={() => setMuted(!muted)}
                className={actionClass}
                aria-label={muted ? t('chat.unmuteVideo') : t('chat.muteVideo')}
              >
                {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            )}
            {story.mine && (
              <>
                {!story.archived && (
                  <button
                    type="button"
                    onClick={openEdit}
                    className={actionClass}
                    aria-label={t('chat.editStory', { defaultValue: 'Chỉnh sửa tin' })}
                  >
                    <Pencil size={18} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className={actionClass}
                  aria-label={t('chat.deleteStory', { defaultValue: 'Xóa tin' })}
                >
                  <Trash2 size={18} />
                </button>
              </>
            )}
          </div>
        </header>
        <div className="pointer-events-none relative z-10 flex flex-1">
          <button
            type="button"
            aria-label={t('chat.previousStory')}
            disabled={index <= 0}
            onClick={previous}
            className="pointer-events-auto w-1/4"
          />
          <div className="flex-1" />
          {hasNext && (
            <button
              type="button"
              aria-label={t('chat.nextStory')}
              onClick={next}
              className="pointer-events-auto w-1/4"
            />
          )}
        </div>
        <footer className="relative z-10 space-y-3 p-4">
          {isMedia && caption && (
            <p className="whitespace-pre-wrap break-words text-center text-sm font-medium">
              {caption}
            </p>
          )}
          {story.mine ? (
            <button
              type="button"
              onClick={() => setShowViews(true)}
              className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm text-card-foreground"
            >
              <Eye size={18} />
              {t('chat.storyViewers', { defaultValue: 'Người xem' })}
              {storyReactions.data?.pages[0].totalCount !== undefined && (
                <span>
                  {' '}
                  ·{' '}
                  {t('chat.storyReactionCount', { count: storyReactions.data.pages[0].totalCount })}
                </span>
              )}
            </button>
          ) : (
            <>
              {allowReactions && (
                <div className="flex flex-wrap justify-center gap-2">
                  {reactions.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => void toggleReaction(emoji)}
                      disabled={reactionPending}
                      aria-label={emoji}
                      aria-busy={reactionPending}
                      aria-pressed={reaction === emoji}
                      className={cn(
                        'grid size-10 place-items-center rounded-full bg-muted text-2xl hover:bg-accent',
                        reaction === emoji && 'ring-2 ring-primary',
                      )}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
              {allowReplies && (
                <form onSubmit={sendReply} className="flex flex-wrap gap-2">
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={t('chat.replyPlaceholder', { defaultValue: 'Trả lời tin...' })}
                    aria-invalid={replyLength.isOverLimit || undefined}
                    aria-describedby={
                      replyLength.isNearLimit ? 'story-reply-length-feedback' : undefined
                    }
                    className="min-w-0 flex-1 rounded-full border border-border bg-background px-4 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-ring"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim() || reply.isPending || replyLength.isOverLimit}
                    className={cn(actionClass, 'disabled:opacity-40')}
                    aria-label={t('chat.send', { defaultValue: 'Gửi' })}
                  >
                    <Send size={18} />
                  </button>
                  {replyLength.isNearLimit && (
                    <p
                      id="story-reply-length-feedback"
                      className={cn(
                        'basis-full text-right text-xs',
                        replyLength.isOverLimit ? 'text-destructive' : 'text-muted-foreground',
                      )}
                      role={replyLength.isOverLimit ? 'alert' : 'status'}
                    >
                      {replyLength.isOverLimit
                        ? t('chat.messageTooLong', { max: MESSAGE_MAX_BODY_LENGTH })
                        : t('chat.messageLengthCounter', {
                            count: replyLength.count,
                            max: MESSAGE_MAX_BODY_LENGTH,
                          })}
                    </p>
                  )}
                </form>
              )}
            </>
          )}
        </footer>
      </section>
      {hasNext && (
        <button
          type="button"
          onClick={next}
          className="absolute right-3 top-1/2 z-20 hidden size-10 place-items-center rounded-full bg-muted text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring md:grid"
          aria-label={t('chat.nextStory', { defaultValue: 'Tin tiếp theo' })}
        >
          <ArrowRight size={20} />
        </button>
      )}
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="text-foreground">
          <DialogHeader>
            <DialogTitle>{t('chat.editStory', { defaultValue: 'Chỉnh sửa tin' })}</DialogTitle>
          </DialogHeader>
          <textarea
            value={editCaption}
            onChange={(e) => setEditCaption(e.target.value)}
            maxLength={STORY_MAX_CAPTION_LENGTH}
            rows={4}
            className="w-full rounded-lg border border-border bg-background p-3"
          />
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={editAllowReplies}
              onChange={(e) => setEditAllowReplies(e.target.checked)}
            />
            {t('chat.allowStoryReplies', { defaultValue: 'Cho phép trả lời' })}
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={editAllowReactions}
              onChange={(e) => setEditAllowReactions(e.target.checked)}
            />
            {t('chat.allowStoryReactions', { defaultValue: 'Cho phép bày tỏ cảm xúc' })}
          </label>
          <button
            type="button"
            disabled={update.isPending || (story.kind === 'TEXT' && !editCaption.trim())}
            onClick={() => void saveEdit()}
            className="rounded-lg bg-primary p-2 font-semibold text-primary-foreground disabled:opacity-50"
          >
            {t('common.save', { defaultValue: 'Lưu' })}
          </button>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="text-foreground">
          <DialogHeader>
            <DialogTitle>
              {t('chat.deleteStoryConfirm', { defaultValue: 'Xóa tin này?' })}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {story.archived ? t('chat.archiveDeleteHint') : t('chat.deleteStoryHint')}
          </p>
          <button
            type="button"
            disabled={remove.isPending}
            onClick={() => void deleteCurrent()}
            className="rounded-lg bg-destructive p-2 font-semibold text-destructive-foreground disabled:opacity-50"
          >
            {t('chat.deleteStory', { defaultValue: 'Xóa tin' })}
          </button>
        </DialogContent>
      </Dialog>
      <Dialog open={showViews} onOpenChange={setShowViews}>
        <DialogContent className="text-foreground">
          <DialogHeader>
            <DialogTitle>
              {viewerTab === 'views' ? t('chat.storyViewers') : t('chat.storyReactions')}{' '}
              {viewerTab === 'views' && views.data
                ? `(${views.data.pages[0].totalViewsCount})`
                : ''}
            </DialogTitle>
          </DialogHeader>
          <div aria-label={t('chat.storyActivity')} className="flex gap-2 border-b">
            <button
              type="button"
              aria-pressed={viewerTab === 'views'}
              onClick={() => setViewerTab('views')}
              className={cn(
                'px-3 py-2 text-sm',
                viewerTab === 'views' && 'border-b-2 border-primary font-semibold',
              )}
            >
              {t('chat.storyViewers')}
            </button>
            {!story.archived && (
              <button
                type="button"
                aria-pressed={viewerTab === 'reactions'}
                onClick={() => setViewerTab('reactions')}
                className={cn(
                  'px-3 py-2 text-sm',
                  viewerTab === 'reactions' && 'border-b-2 border-primary font-semibold',
                )}
              >
                {t('chat.storyReactions')}
              </button>
            )}
          </div>
          {viewerTab === 'reactions' && storyReactions.data?.pages[0].summary && (
            <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
              <span>
                {t('chat.storyReactionCount', {
                  count:
                    storyReactions.data.pages[0].totalCount ??
                    storyReactions.data.pages[0].summary.reduce((sum, item) => sum + item.count, 0),
                })}
              </span>
              {storyReactions.data.pages[0].summary.map((item) => (
                <span key={item.emoji} className="rounded-full bg-muted px-2 py-1 text-foreground">
                  {item.emoji} {item.count}
                </span>
              ))}
            </div>
          )}
          {viewerTab === 'views' ? (
            views.isPending ? (
              <p>{t('chat.pending')}</p>
            ) : views.isError && !views.data ? (
              <div>
                <p>{t('chat.storyActivityError')}</p>
                <button
                  type="button"
                  onClick={() => void views.refetch()}
                  className="text-sm underline"
                >
                  {t('chat.tryAgain')}
                </button>
              </div>
            ) : views.data?.pages.some((page) => page.items.length) ? (
              <ul className="max-h-80 space-y-3 overflow-y-auto">
                {views.data.pages
                  .flatMap((page) => page.items)
                  .map((item) => (
                    <li key={item.user.id} className="flex items-center gap-3">
                      <UserAvatar
                        name={item.user.fullName}
                        src={item.user.avatarUrl}
                        className="size-9"
                      />
                      <span className="flex-1 text-sm">{item.user.fullName}</span>
                      {item.reaction && <span aria-label={item.reaction}>{item.reaction}</span>}
                    </li>
                  ))}
                {views.hasNextPage && (
                  <li>
                    <button
                      type="button"
                      disabled={views.isFetchingNextPage}
                      onClick={() => void views.fetchNextPage()}
                      className="text-sm underline"
                    >
                      {views.isFetchNextPageError ? t('chat.tryAgain') : t('chat.loadMore')}
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t('chat.noStoryViews')}</p>
            )
          ) : storyReactions.isPending ? (
            <p>{t('chat.pending')}</p>
          ) : storyReactions.isError && !storyReactions.data ? (
            <div>
              <p>{t('chat.storyActivityError')}</p>
              <button
                type="button"
                onClick={() => void storyReactions.refetch()}
                className="text-sm underline"
              >
                {t('chat.tryAgain')}
              </button>
            </div>
          ) : storyReactions.data?.pages.some((page) => page.items.length) ? (
            <ul className="max-h-80 space-y-3 overflow-y-auto">
              {storyReactions.data.pages
                .flatMap((page) => page.items)
                .map((item) => (
                  <li key={item.userId} className="flex items-center gap-3">
                    <UserAvatar
                      name={item.user.fullName}
                      src={item.user.avatarUrl}
                      className="size-9"
                    />
                    <span className="flex-1 text-sm">{item.user.fullName}</span>
                    <span aria-label={item.reaction} className="text-xl">
                      {item.reaction}
                    </span>
                  </li>
                ))}
              {storyReactions.hasNextPage && (
                <li>
                  <button
                    type="button"
                    disabled={storyReactions.isFetchingNextPage}
                    onClick={() => void storyReactions.fetchNextPage()}
                    className="text-sm underline"
                  >
                    {storyReactions.isFetchNextPageError ? t('chat.tryAgain') : t('chat.loadMore')}
                  </button>
                </li>
              )}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t('chat.noStoryReactions')}</p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
