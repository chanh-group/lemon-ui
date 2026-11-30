import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ArrowTurnBackwardIcon as ReplyData,
  CheckCheckIcon as CheckCheckData,
  CheckIcon as CheckData,
  Clock01Icon as ClockData,
  Delete02Icon as DeleteData,
  Film01Icon as FilmData,
  Image01Icon as ImageIconData,
  LoaderCircleIcon as LoaderData,
  Share01Icon as ForwardData,
  StickerIcon as StickerData,
} from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
const Check = createIcon(CheckData)
const CheckCheck = createIcon(CheckCheckData)
const Clock = createIcon(ClockData)
const DeleteIcon = createIcon(DeleteData)
const Film = createIcon(FilmData)
const ImageIcon = createIcon(ImageIconData)
const Loader = createIcon(LoaderData)
const Sticker = createIcon(StickerData)
const ForwardIcon = createIcon(ForwardData)
const ReplyIcon = createIcon(ReplyData)
import { UserAvatar } from '@/components/common/UserAvatar'
import { useAuth } from '@/features/auth/api'
import { TypingIndicator } from './TypingIndicator'
import { resolveReplyQuote } from '@/features/messaging/utils/replyQuote'
import { useReplyTarget } from '@/features/messaging/hooks/useReplyTarget'
import type { MessageReplyTarget } from '@/features/messaging/types/message.types'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import type {
  ChatMessage,
  DayGroup,
  MessageAttachmentItem,
} from '@/features/messaging/types/message.types'
import type { MessageScrollPosition } from '@/features/messaging/utils/messageScrollPosition'
import { isAudio, isImage, isVideo } from '@/features/file/utils/fileTypes'
import { TEXT_STORY_BG } from '@/features/story/data/storiesData'
import { MESSAGE_MAX_BODY_LENGTH } from '@/config/constants'
import { getMessageLengthState } from '@/features/messaging/utils/messageLength'
import {
  UnresolvedMessageActionError,
  useReactMessageMutation,
  useRevokeMessageMutation,
  useEditMessageMutation,
  useDeleteMessageForMeMutation,
} from '@/features/messaging/hooks/useMessages'
import { MessageActionPill } from './AttachmentActionMenu'
import { AttachmentBubble } from './AttachmentBubble'
import { ImageLightboxModal } from './ImageLightboxModal'
import { DocumentPreviewModal } from './DocumentPreviewModal'
import { ForwardMessageModal } from './ForwardMessageModal'
import { CallCard } from '@/features/call/components/CallCard'

// ---------------- logics tách cụm tin ----------------

// Khoảng cách (# phút) tối đa để tin liền cùng người gửi nằm trong 1 cụm (Signal style)
const GROUP_GAP_MIN = 5

export interface MessageGroup {
  fromMe: boolean
  sender?: string
  senderId?: string
  messages: ChatMessage[]
}

export function newestVisibleIncoming(
  messages: Array<{ id: string; fromMe: boolean; bottom: number }>,
  top: number,
  bottom: number,
): string | undefined {
  return messages
    .filter(
      (message) =>
        !message.fromMe &&
        !message.id.startsWith('temp-') &&
        message.bottom > top &&
        message.bottom <= bottom,
    )
    .at(-1)?.id
}

function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)
}

/** Nhóm tin nhắn liền kề cùng người gửi; tách cụm nếu lệch giờ. */
export function buildMessageGroups(messages: ChatMessage[]): MessageGroup[] {
  const out: MessageGroup[] = []
  for (const msg of messages) {
    const prev = out[out.length - 1]
    if (
      prev &&
      msg.kind !== 'call' &&
      prev.messages[prev.messages.length - 1].kind !== 'call' &&
      prev.fromMe === msg.fromMe &&
      (msg.fromMe ||
        (msg.senderId && prev.senderId === msg.senderId) ||
        (!msg.senderId && !prev.senderId && prev.sender === msg.sender)) &&
      toMinutes(msg.time) - toMinutes(prev.messages[prev.messages.length - 1].time) <= GROUP_GAP_MIN
    ) {
      prev.messages.push(msg)
    } else {
      out.push({ fromMe: msg.fromMe, sender: msg.sender, senderId: msg.senderId, messages: [msg] })
    }
  }
  return out
}

/** Bo góc mỗi bubble theo vị trí first/middle/last trong cụm. */
function bubbleRadius(pos: number, total: number, isMe: boolean, hasMedia: boolean): string {
  if (total === 1) return isMe ? 'rounded-2xl rounded-br-md' : 'rounded-2xl rounded-bl-md'
  if (pos === 0) return isMe ? 'rounded-t-2xl rounded-b-md' : 'rounded-t-2xl rounded-b-md'
  if (pos === total - 1) {
    return isMe
      ? `rounded-t-md rounded-b-2xl rounded-br-md${hasMedia ? '' : ' rounded-br-sm'}`
      : 'rounded-t-md rounded-b-2xl rounded-bl-sm'
  }
  return 'rounded-md'
}

// ---------------- UI bubbles ----------------

function MediaIcon({ kind }: { kind: ChatMessage['kind'] }) {
  if (kind === 'gif') return <Film className="size-7" aria-hidden="true" />
  if (kind === 'sticker') return <Sticker className="size-7" aria-hidden="true" />
  return <ImageIcon className="size-7" aria-hidden="true" />
}

export function MediaBubble({ label, kind }: { label: string; kind: ChatMessage['kind'] }) {
  const { t } = useTranslation()
  const isGif = kind === 'gif'
  const displayLabel =
    kind === 'photo'
      ? t('chat.photo')
      : kind === 'video'
        ? t('chat.video')
        : label || t('chat.attachment')
  return (
    <span
      className={cn(
        'flex aspect-video w-60 max-w-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-xl p-2 text-xs font-medium',
        isGif
          ? 'bg-foreground text-primary'
          : 'bg-linear-to-br from-primary via-secondary to-ring text-foreground',
      )}
    >
      <MediaIcon kind={kind} />
      <span className="w-full max-w-full truncate px-2 text-center select-none">
        {displayLabel}
      </span>
    </span>
  )
}

export function StoryReplyQuote({
  preview,
  onOpen,
  isMe = false,
  authorName,
  interaction = 'reply',
}: {
  preview: ChatMessage['storyPreview']
  onOpen?: (id: string) => void
  isMe?: boolean
  authorName?: string
  interaction?: ChatMessage['storyInteraction']
}) {
  const { t } = useTranslation()

  if (!preview) {
    return (
      <div className="mb-2 max-w-full rounded-lg bg-muted/50 p-1.5 text-left text-xs italic text-muted-foreground">
        {t('chat.replyUnavailableStory')}
      </div>
    )
  }

  const name = authorName?.trim()
  const label =
    interaction === 'reaction'
      ? !isMe && name
        ? t('chat.partnerReactedStory', { name })
        : t('chat.youReactedStory')
      : !isMe && name
        ? t('chat.partnerRepliedToYourStory', { name })
        : isMe && name
          ? t('chat.repliedToStoryOf', { name })
          : t('chat.replyToStory')

  const isTextStory = preview.kind === 'TEXT' || preview.kind === 'text'
  const isVideo = preview.kind === 'VIDEO'
  const mediaUrl = preview.mediaUrl?.trim() || undefined
  const caption = preview.caption?.trim() || undefined

  return (
    <button
      type="button"
      onClick={() => onOpen?.(preview.id)}
      className={cn('mb-1.5 flex max-w-full flex-col gap-1 text-left text-xs', isMe && 'items-end')}
    >
      <span className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
        <ReplyIcon className="size-3 shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </span>
      <span
        className={cn(
          'flex aspect-9/16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-center text-[8px] ring-1 ring-border',
          // Nền tin văn bản = gradient cố định như lúc tạo (StoryViewer/StoriesArchivePage)
          isTextStory && 'bg-linear-to-br',
          isTextStory && (preview.background || TEXT_STORY_BG),
          isMe && 'self-end',
        )}
      >
        {isTextStory ? (
          <span className="line-clamp-4 wrap-break-words p-1 text-[8px] font-medium leading-tight text-foreground">
            {caption || ''}
          </span>
        ) : mediaUrl ? (
          isVideo ? (
            <video src={mediaUrl} muted preload="metadata" className="size-full object-cover" />
          ) : (
            <img src={mediaUrl} alt="" className="size-full object-cover" />
          )
        ) : (
          <span className="text-[10px] text-muted-foreground">Story</span>
        )}
      </span>
      {!isTextStory && caption && (
        <span
          className={cn('max-w-40 truncate text-xs text-muted-foreground', isMe && 'text-right')}
        >
          {caption}
        </span>
      )}
    </button>
  )
}

export function MessageReplyBubbleQuote({
  conversationId,
  replyToId,
  initialTarget,
  onJumpToMessage,
}: {
  conversationId?: string
  replyToId: string
  initialTarget?: MessageReplyTarget | null
  onJumpToMessage?: (messageId: string) => void
}) {
  const { t } = useTranslation()
  const { target, isLoading } = useReplyTarget(conversationId, replyToId, initialTarget)
  const quote = resolveReplyQuote(target, t)
  const isVideo =
    target?.storyPreview?.kind === 'VIDEO' || target?.previewAttachment?.kind === 'VIDEO'

  return (
    <button
      type="button"
      onClick={quote.canNavigate ? () => onJumpToMessage?.(replyToId) : undefined}
      aria-disabled={!quote.canNavigate}
      className={cn(
        'mb-1 flex min-w-0 max-w-full items-center gap-2 overflow-hidden rounded border-l-2 border-muted-foreground/30 bg-muted/40 px-2 py-1 text-left text-[11px] text-muted-foreground hover:bg-muted/70',
        !quote.canNavigate && 'cursor-default hover:bg-muted/40',
      )}
    >
      {quote.thumbnailUrl &&
        (isVideo ? (
          <video
            src={quote.thumbnailUrl}
            muted
            preload="metadata"
            className="size-9 shrink-0 rounded object-cover"
          />
        ) : (
          <img
            src={quote.thumbnailUrl}
            alt={
              target?.previewAttachment?.fileName ??
              target?.attachments?.[0]?.fileName ??
              quote.label
            }
            className="size-9 shrink-0 rounded object-cover"
          />
        ))}
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block truncate',
            quote.availability !== 'available' && 'italic opacity-80',
          )}
        >
          {isLoading ? '...' : quote.label}
        </span>
      </span>
    </button>
  )
}

export const MessageRowView = memo(function MessageRowView({
  conversationId,
  group,
  messageIndex,
  senderLabel,
  senderAvatarUrl,
  currentUserId,
  isGroup,
  onOpenLightbox,
  onOpenDocument,
  onRevoke,
  onDeleteForMe,
  onEdit,
  onReact,
  onForward,
  onReply,
  onJumpToMessage,
  onOpenStoryReply,
  onRetryMessage,
  highlighted,
  pendingAction,
}: {
  conversationId?: string
  group: MessageGroup
  messageIndex: number
  senderLabel: string
  senderAvatarUrl?: string | null
  currentUserId?: string
  isGroup?: boolean
  onOpenLightbox: (attachment: MessageAttachmentItem) => void
  onOpenDocument: (attachment: MessageAttachmentItem) => void
  onRevoke?: (messageId: string) => void
  onDeleteForMe?: (messageId: string) => void
  onEdit?: (messageId: string, body: string) => Promise<boolean>
  onReact?: (messageId: string, emoji: string) => void
  onForward?: (message: ChatMessage) => void
  onReply?: (message: ChatMessage) => void
  onJumpToMessage?: (messageId: string) => void
  onOpenStoryReply?: (storyId: string) => void
  onRetryMessage?: (messageId: string) => void
  highlighted?: boolean
  /** Thao tác phá hủy đang chờ server xác nhận cho tin này (khóa thao tác lặp). */
  pendingAction?: 'revoke' | 'delete'
}) {
  const { t } = useTranslation()
  const isMe = group.fromMe
  const total = group.messages.length
  const msg = group.messages[messageIndex]
  const isFirst = messageIndex === 0
  const isLast = messageIndex === total - 1
  const authorName = group.sender ?? senderLabel
  const hasAttachments = Boolean(msg.attachments && msg.attachments.length > 0)
  const firstAttachment = hasAttachments ? msg.attachments![0] : undefined
  const hasStoryReply = !msg.deletedAt && Boolean(msg.storyPreview || msg.storyId)

  const [isHeld, setIsHeld] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [editDraft, setEditDraft] = useState('')
  const [isSavingEdit, setIsSavingEdit] = useState(false)
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const editLength = getMessageLengthState(editDraft)

  const saveEdit = async () => {
    if (isSavingEdit || !onEdit) return
    if (!editDraft.trim() || editLength.isOverLimit) return
    if (editDraft === msg.text) {
      setIsEditing(false)
      return
    }
    setIsSavingEdit(true)
    try {
      if (await onEdit(msg.id, editDraft)) setIsEditing(false)
    } finally {
      setIsSavingEdit(false)
    }
  }

  const handleTouchStart = () => {
    holdTimerRef.current = setTimeout(() => {
      setIsHeld(true)
    }, 350)
  }

  const handleTouchEnd = () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
  }

  const handleQuickPreview = (attachment: MessageAttachmentItem) => {
    if (isImage(attachment.mimeType, attachment.fileName)) {
      onOpenLightbox(attachment)
    } else {
      onOpenDocument(attachment)
    }
  }

  // Floating 3-button Action Bar on hover/hold (Messenger-style: Emoji, Forward, 3-dots)
  const showActions = isHeld || isMenuOpen
  const actionBar = pendingAction ? null : msg.deletedAt && onDeleteForMe ? (
    <button
      type="button"
      onClick={() => onDeleteForMe(msg.id)}
      aria-label={t('chat.deleteMessage')}
      title={t('chat.deleteMessage')}
      className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-card text-destructive hover:bg-muted"
    >
      <DeleteIcon className="size-4" aria-hidden="true" />
    </button>
  ) : !msg.deletedAt ? (
    <div
      className={cn(
        'flex items-center gap-1 transition-opacity duration-150',
        showActions
          ? 'opacity-100 pointer-events-auto'
          : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto',
      )}
    >
      <MessageActionPill
        message={msg}
        attachment={firstAttachment}
        isMe={isMe}
        onPreview={handleQuickPreview}
        onRevoke={onRevoke}
        onDeleteForMe={onDeleteForMe}
        onEdit={
          onEdit
            ? (message) => {
                setEditDraft(message.text ?? '')
                setIsEditing(true)
                setIsHeld(false)
              }
            : undefined
        }
        onReact={onReact}
        onForward={onForward}
        onReply={msg.status === 'sending' || msg.status === 'uncertain' ? undefined : onReply}
        align={isMe ? 'end' : 'start'}
        onOpenChange={setIsMenuOpen}
      />
    </div>
  ) : null

  const isPureMedia =
    hasAttachments &&
    !msg.text &&
    (isImage(firstAttachment?.mimeType, firstAttachment?.fileName) ||
      isVideo(firstAttachment?.mimeType, firstAttachment?.fileName))

  const isMediaWithCaption =
    hasAttachments &&
    Boolean(msg.text) &&
    (isImage(firstAttachment?.mimeType, firstAttachment?.fileName) ||
      isVideo(firstAttachment?.mimeType, firstAttachment?.fileName))

  return (
    <div
      data-message-id={msg.id}
      aria-busy={Boolean(pendingAction)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      className={cn(
        'group flex w-full flex-col rounded-lg transition-colors',
        highlighted && 'bg-primary/15',
        messageIndex > 0 && 'mt-0.5',
      )}
    >
      {hasStoryReply && (
        <div className={cn('mb-1 flex w-full', isMe ? 'justify-end' : 'justify-start pl-9.5')}>
          <div className="max-w-[78%] sm:max-w-[65%]">
            <StoryReplyQuote
              preview={msg.storyPreview ?? null}
              onOpen={onOpenStoryReply}
              isMe={isMe}
              authorName={senderLabel}
              interaction={msg.storyInteraction}
            />
          </div>
        </div>
      )}

      <div
        className={cn('flex w-full items-center', isMe ? 'justify-end' : 'justify-start gap-2.5')}
      >
        {!isMe && isLast && (
          <UserAvatar
            name={authorName}
            src={msg.senderAvatarUrl ?? senderAvatarUrl}
            className="mt-auto mb-4 size-7"
            fallbackClassName="text-[10px]"
          />
        )}
        {!isMe && !isLast && <span aria-hidden="true" className="size-7 shrink-0" />}

        {/* Single Message Box */}
        <div
          className={cn(
            'flex max-w-[78%] flex-col sm:max-w-[65%]',
            isEditing && 'w-[78%] sm:w-[min(65%,28rem)]',
            isMe ? 'items-end' : 'items-start',
            msg.status === 'sending' && !pendingAction && 'opacity-80',
            pendingAction && 'opacity-60',
          )}
        >
          <div
            className={cn(
              'flex max-w-full flex-col',
              isEditing ? 'w-full' : 'w-fit',
              isMe ? 'items-end' : 'items-start',
            )}
          >
            <div className="relative w-fit max-w-full">
              {/* 3 action buttons, centered on the bubble box only */}
              {!isEditing && actionBar && (
                <div
                  className={cn(
                    'absolute top-1/2 -translate-y-1/2',
                    isMe ? 'right-full mr-1.5' : 'left-full ml-1.5',
                  )}
                >
                  {actionBar}
                </div>
              )}
              <div
                className={cn(
                  'w-fit max-w-full text-sm leading-relaxed wrap-break-word whitespace-pre-wrap',
                  isEditing && 'w-full',
                  isPureMedia
                    ? 'p-0 bg-transparent border-0 shadow-none'
                    : isMediaWithCaption
                      ? cn(
                          'p-0 overflow-hidden shadow-sm',
                          isMe
                            ? 'bg-secondary text-foreground'
                            : 'border border-border bg-card text-foreground',
                          bubbleRadius(messageIndex, total, isMe, true),
                        )
                      : cn(
                          'px-3.5 py-2.5 shadow-sm',
                          isMe
                            ? 'bg-secondary text-foreground'
                            : 'border border-border bg-card text-foreground',
                          bubbleRadius(messageIndex, total, isMe, msg.kind !== 'text'),
                        ),
                )}
              >
                {isFirst && !isMe && isGroup && group.sender && (
                  <span className="mb-1 block text-xs font-bold text-brand-ink">
                    {group.sender}
                  </span>
                )}

                {!msg.deletedAt && msg.isForwarded && (
                  <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground/80 italic select-none">
                    <ForwardIcon className="size-3 text-primary" />
                    <span>{t('chat.forwarded', 'Đã chuyển tiếp')}</span>
                  </div>
                )}

                {!msg.deletedAt && msg.replyToId && (
                  <MessageReplyBubbleQuote
                    conversationId={conversationId}
                    replyToId={msg.replyToId}
                    initialTarget={msg.replyTarget}
                    onJumpToMessage={onJumpToMessage}
                  />
                )}

                {msg.deletedAt ? (
                  <span className="italic text-muted-foreground text-xs">
                    {t('chat.messageRevokedText')}
                  </span>
                ) : (
                  <>
                    {/* Render Attachments if present (Single Box) */}
                    {hasAttachments && (
                      <div className="flex flex-col gap-1.5">
                        {msg.attachments!.map((att) => (
                          <AttachmentBubble
                            key={att.id}
                            attachment={att}
                            onOpenLightbox={onOpenLightbox}
                            onOpenDocument={onOpenDocument}
                            hasCaption={Boolean(msg.text)}
                          />
                        ))}
                      </div>
                    )}

                    {isEditing ? (
                      <div className="flex flex-col gap-2">
                        <textarea
                          autoFocus
                          value={editDraft}
                          onChange={(event) => setEditDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape' && !isSavingEdit) setIsEditing(false)
                            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                              event.preventDefault()
                              void saveEdit()
                            }
                          }}
                          disabled={isSavingEdit}
                          rows={3}
                          aria-label={t('chat.editMessage')}
                          aria-invalid={editLength.isOverLimit || undefined}
                          aria-describedby={
                            editLength.isNearLimit ? `edit-length-${msg.id}` : undefined
                          }
                          className="min-h-20 w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        />
                        {editLength.isNearLimit && (
                          <p
                            id={`edit-length-${msg.id}`}
                            className={`text-right text-xs ${
                              editLength.isOverLimit ? 'text-destructive' : 'text-muted-foreground'
                            }`}
                            role={editLength.isOverLimit ? 'alert' : 'status'}
                          >
                            {editLength.isOverLimit
                              ? t('chat.messageTooLong', { max: MESSAGE_MAX_BODY_LENGTH })
                              : t('chat.messageLengthCounter', {
                                  count: editLength.count,
                                  max: MESSAGE_MAX_BODY_LENGTH,
                                })}
                          </p>
                        )}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setIsEditing(false)}
                            disabled={isSavingEdit}
                            className="rounded-md px-3 py-1 text-xs hover:bg-muted disabled:opacity-50"
                          >
                            {t('chat.cancelEdit')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void saveEdit()}
                            disabled={
                              isSavingEdit ||
                              !editDraft.trim() ||
                              editLength.isOverLimit ||
                              editDraft === msg.text
                            }
                            className="rounded-md bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                          >
                            {t('chat.saveEdit')}
                          </button>
                        </div>
                      </div>
                    ) : msg.text ? (
                      <div className={cn(isMediaWithCaption && 'px-3.5 py-2 text-sm')}>
                        {msg.text}
                      </div>
                    ) : null}

                    {/* Legacy fallback for media without attachments */}
                    {!hasAttachments && !msg.storyPreview && msg.kind !== 'text' && (
                      <span className="flex flex-col gap-1.5">
                        <MediaBubble
                          label={msg.photoLabel ?? t('chat.attachment')}
                          kind={msg.kind}
                        />
                        {msg.text && <span>{msg.text}</span>}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>

            {msg.editedAt && !msg.deletedAt && !isEditing && (
              <span className="mt-1 px-1 text-[11px] text-muted-foreground">
                {t('chat.messageEditedLabel')}
              </span>
            )}

            {pendingAction && (
              <span
                role="status"
                className="mt-1 flex items-center gap-1 px-1 text-[11px] text-muted-foreground"
              >
                <Loader className="size-3 animate-spin" aria-hidden="true" />
                {pendingAction === 'revoke' ? t('chat.revokingMessage') : t('chat.deletingMessage')}
              </span>
            )}

            {/* Reactions floating independently outside the bubble, matching image 2 & Messenger */}
            {!msg.deletedAt && msg.reactions && msg.reactions.length > 0 && (
              <div
                className="-mt-2.5 z-10 flex max-w-full flex-wrap justify-end gap-1 select-none self-end mr-1.5"
                aria-label={t('chat.reactions')}
              >
                {msg.reactions.map((r, i) => {
                  const isString = typeof r === 'string'
                  const emoji = isString ? r : r.emoji
                  const count = isString ? 1 : r.count
                  const userIds = isString ? [] : r.userIds
                  const myReaction = currentUserId ? userIds.includes(currentUserId) : false

                  return (
                    <button
                      key={`${emoji}-${i}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onReact?.(msg.id, emoji)
                      }}
                      disabled={Boolean(pendingAction)}
                      className={cn(
                        'flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs shadow-xs transition-all active:scale-95 cursor-pointer select-none',
                        myReaction
                          ? 'border-primary/80 bg-secondary text-brand-ink font-semibold ring-1 ring-primary/30 shadow-xs'
                          : 'border-border/80 bg-card hover:bg-muted text-foreground shadow-xs',
                      )}
                      title={myReaction ? t('chat.removeReaction', 'Bỏ cảm xúc') : emoji}
                    >
                      <span>{emoji}</span>
                      {count > 1 && <span className="text-[11px] font-medium">{count}</span>}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {(isLast || msg.status === 'uncertain' || msg.status === 'failed') && (
            <span
              className={cn(
                'mt-1 flex items-center gap-1 px-1 text-[11px] text-muted-foreground',
                isMe ? 'justify-end' : 'justify-start',
              )}
            >
              {msg.time}
              {isMe &&
                (msg.status === 'sending' ? (
                  <Clock
                    className="size-3.5 text-muted-foreground animate-pulse"
                    aria-label={t('chat.sending')}
                  />
                ) : msg.status === 'uncertain' || msg.status === 'failed' ? (
                  <button
                    type="button"
                    onClick={() => onRetryMessage?.(msg.id)}
                    title={
                      msg.status === 'uncertain' ? t('chat.sendUncertain') : t('chat.failedMessage')
                    }
                    className="text-destructive underline"
                  >
                    {t('chat.retrySend')}
                  </button>
                ) : msg.status === 'read' ? (
                  <CheckCheck className="size-3.5 text-brand-ink" aria-label={t('chat.read')} />
                ) : (
                  <Check className="size-3.5" aria-label={t('chat.sent')} />
                ))}
            </span>
          )}
        </div>
      </div>
    </div>
  )
})

interface MessageListProps {
  groups: DayGroup[]
  senderLabel: string
  senderAvatarUrl?: string | null
  scrollRef: RefObject<HTMLDivElement | null>
  scrollElement: HTMLDivElement | null
  isVisible: boolean
  conversationId?: string
  isGroup?: boolean
  typingUserCount?: number
  typingNames?: string[]
  /** Còn đang ở cuối danh sách thì tự bám tin mới nhất; cuộn lên thì thôi. */
  followBottom?: boolean
  onReply?: (message: ChatMessage) => void
  onJumpToMessage?: (messageId: string) => void
  onOpenStoryReply?: (storyId: string) => void
  onVisibleMessage?: (messageId: string) => void
  onRetryMessage?: (messageId: string) => void
  restorePosition?: MessageScrollPosition
}

export interface MessageListHandle {
  scrollToEnd: (behavior?: ScrollBehavior) => void
  scrollToMessage: (messageId: string) => boolean
  firstVisibleMessage: () => Extract<MessageScrollPosition, { kind: 'message' }> | undefined
}

type MessageListRow =
  | { kind: 'date'; key: string; date: string }
  | { kind: 'typing'; key: string }
  | { kind: 'message'; key: string; group: MessageGroup; messageIndex: number }

/** Ước lượng chiều cao theo loại tin để scrollbar và anchor ổn định khi cuộn lịch sử. */
function estimateRowHeight(row: MessageListRow | undefined): number {
  if (!row) return 80
  if (row.kind === 'date') return 48
  if (row.kind === 'typing') return 48
  const msg = row.group.messages[row.messageIndex]
  if (!msg) return 80
  if (msg.deletedAt) return 64
  const attachment = msg.attachments?.[0]
  if (attachment) {
    if (isImage(attachment.mimeType, attachment.fileName)) return 300
    if (isVideo(attachment.mimeType, attachment.fileName)) return 300
    if (isAudio(attachment.mimeType, attachment.fileName)) return 64
    return 80
  }
  if (msg.text) return Math.min(140, 44 + Math.ceil(msg.text.length / 38) * 20)
  return 80
}

export const MessageList = forwardRef<MessageListHandle, MessageListProps>(function MessageList(
  {
    groups,
    senderLabel,
    senderAvatarUrl,
    scrollRef,
    scrollElement,
    isVisible,
    conversationId,
    isGroup,
    typingUserCount = 0,
    typingNames,
    followBottom = true,
    onVisibleMessage,
    onRetryMessage,
    restorePosition,
    onReply,
    onJumpToMessage,
    onOpenStoryReply,
  },
  ref,
) {
  'use no memo'

  const { t } = useTranslation()
  const { user } = useAuth()
  const currentUserId = user?.id

  const [lightboxAttachment, setLightboxAttachment] = useState<MessageAttachmentItem | null>(null)
  const [documentAttachment, setDocumentAttachment] = useState<MessageAttachmentItem | null>(null)
  const [pendingRemoval, setPendingRemoval] = useState<Record<string, 'revoke' | 'delete'>>({})
  const pendingRemovalRef = useRef<Set<string>>(new Set())
  const [forwardingMessage, setForwardingMessage] = useState<ChatMessage | null>(null)
  const [highlightedMessage, setHighlightedMessage] = useState<string | null>(null)
  useEffect(() => {
    if (!highlightedMessage) return
    const timer = setTimeout(() => setHighlightedMessage(null), 2000)
    return () => clearTimeout(timer)
  }, [highlightedMessage])

  const revokeMutation = useRevokeMessageMutation(conversationId ?? null)
  const editMutation = useEditMessageMutation(conversationId ?? null)
  const deleteForMeMutation = useDeleteMessageForMeMutation(conversationId ?? null)
  const reactMutation = useReactMessageMutation(conversationId ?? null)
  const revokeMessage = revokeMutation.mutate
  const editMessage = editMutation.mutateAsync
  const deleteForMe = deleteForMeMutation.mutate
  const reactMessage = reactMutation.mutate

  // Callback ổn định để memo của từng row không bị phá khi list re-render lúc cuộn.
  const beginPendingRemoval = useCallback(
    (messageId: string, kind: 'revoke' | 'delete'): boolean => {
      if (pendingRemovalRef.current.has(messageId)) return false
      pendingRemovalRef.current.add(messageId)
      setPendingRemoval((prev) => ({ ...prev, [messageId]: kind }))
      return true
    },
    [],
  )

  const endPendingRemoval = useCallback((messageId: string) => {
    pendingRemovalRef.current.delete(messageId)
    setPendingRemoval((prev) => {
      const next = { ...prev }
      delete next[messageId]
      return next
    })
  }, [])

  const handleRevokeMessage = useCallback(
    (messageId: string) => {
      if (!beginPendingRemoval(messageId, 'revoke')) return
      revokeMessage(messageId, {
        onSuccess: () => {
          toast.success(t('chat.messageRevoked'))
        },
        onError: (error) => {
          toast.error(
            t(
              error instanceof UnresolvedMessageActionError
                ? 'chat.messageActionUncertain'
                : 'chat.messageRevokeFailed',
            ),
          )
        },
        onSettled: () => {
          endPendingRemoval(messageId)
        },
      })
    },
    [revokeMessage, t, beginPendingRemoval, endPendingRemoval],
  )

  const handleEditMessage = useCallback(
    async (messageId: string, body: string) => {
      try {
        await editMessage({ messageId, body })
        toast.success(t('chat.messageEdited'))
        return true
      } catch {
        toast.error(t('chat.messageEditFailed'))
        return false
      }
    },
    [editMessage, t],
  )

  const handleReactMessage = useCallback(
    (messageId: string, emoji: string) => {
      reactMessage({ messageId, emoji })
    },
    [reactMessage],
  )

  const handleDeleteForMe = useCallback(
    (messageId: string) => {
      if (!beginPendingRemoval(messageId, 'delete')) return
      deleteForMe(messageId, {
        onSuccess: () => toast.success(t('chat.messageDeletedForMe')),
        onError: (error) =>
          toast.error(
            t(
              error instanceof UnresolvedMessageActionError
                ? 'chat.messageActionUncertain'
                : 'chat.messageDeleteFailed',
            ),
          ),
        onSettled: () => endPendingRemoval(messageId),
      })
    },
    [deleteForMe, t, beginPendingRemoval, endPendingRemoval],
  )

  const handleForwardMessage = useCallback((message: ChatMessage) => {
    setForwardingMessage(message)
  }, [])

  const rows = useMemo(() => {
    const result: MessageListRow[] = []
    for (const day of groups) {
      result.push({ kind: 'date', key: `date:${day.date}`, date: day.date })
      for (const group of buildMessageGroups(day.messages)) {
        group.messages.forEach((_, messageIndex) => {
          const message = group.messages[messageIndex]
          result.push({
            kind: 'message',
            key: message.id,
            group,
            messageIndex,
          })
        })
      }
    }
    if (typingUserCount > 0) result.push({ kind: 'typing', key: 'typing-indicator' })
    return result
  }, [groups, typingUserCount])

  // TanStack Virtual exposes an imperative instance; this component opts out of compiler memoization above.
  // eslint-disable-next-line react/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollElement,
    getItemKey: (index) => rows[index]?.key ?? index,
    estimateSize: (index) => estimateRowHeight(rows[index]),
    overscan: 10,
    anchorTo: 'end',
    scrollEndThreshold: 120,
  })

  useImperativeHandle(
    ref,
    () => ({
      scrollToEnd: (behavior = 'auto') => virtualizer.scrollToEnd({ behavior }),
      scrollToMessage: (messageId) => {
        const index = rows.findIndex((row) => row.kind === 'message' && row.key === messageId)
        if (index < 0) return false
        virtualizer.scrollToIndex(index, { align: 'center', behavior: 'auto' })
        setHighlightedMessage(messageId)
        return true
      },
      firstVisibleMessage: () => {
        const root = scrollRef.current
        if (!root) return undefined
        const bounds = root.getBoundingClientRect()
        for (const element of root.querySelectorAll<HTMLElement>('[data-index]')) {
          const row = rows[Number(element.dataset.index)]
          const rect = element.getBoundingClientRect()
          if (row?.kind === 'message' && rect.bottom > bounds.top && rect.top < bounds.bottom)
            return { kind: 'message', messageId: row.key, offset: rect.top - bounds.top }
        }
        return undefined
      },
    }),
    [virtualizer, rows, scrollRef],
  )

  const virtualRows = virtualizer.getVirtualItems()
  const visibleRowKeys = virtualRows.map((row) => row.key).join('|')
  const wasVisible = useRef(false)
  const pendingAnchor = useRef<Extract<MessageScrollPosition, { kind: 'message' }> | null>(null)

  useLayoutEffect(() => {
    if (!isVisible) {
      wasVisible.current = false
      pendingAnchor.current = null
      return
    }
    if (!scrollElement || wasVisible.current || rows.length === 0) return
    wasVisible.current = true

    if (restorePosition?.kind === 'message') {
      const index = rows.findIndex(
        (row) => row.kind === 'message' && row.key === restorePosition.messageId,
      )
      if (index >= 0) {
        pendingAnchor.current = restorePosition
        virtualizer.scrollToIndex(index, { align: 'start', behavior: 'auto' })
        return
      }
      virtualizer.scrollToEnd({ behavior: 'auto' })
    }
  }, [isVisible, rows, restorePosition, scrollElement, virtualizer])

  useLayoutEffect(() => {
    const anchor = pendingAnchor.current
    const root = scrollRef.current
    if (!isVisible || !anchor || !root) return
    if (!rows.some((row) => row.kind === 'message' && row.key === anchor.messageId)) {
      pendingAnchor.current = null
      return
    }
    const element = [...root.querySelectorAll<HTMLElement>('[data-message-id]')].find(
      (item) => item.dataset.messageId === anchor.messageId,
    )
    if (!element) return
    const delta =
      element.getBoundingClientRect().top - root.getBoundingClientRect().top - anchor.offset
    pendingAnchor.current = null
    if (Math.abs(delta) > 1) virtualizer.scrollBy(delta, { behavior: 'auto' })
  }, [isVisible, rows, visibleRowKeys, virtualizer, scrollRef])

  // Restore at activation and follow new rows through one scroll authority.
  useLayoutEffect(() => {
    if (rows.length === 0 || !followBottom || !isVisible) return
    virtualizer.scrollToEnd({ behavior: 'auto' })
    const frame = requestAnimationFrame(() => virtualizer.scrollToEnd({ behavior: 'auto' }))
    return () => cancelAnimationFrame(frame)
  }, [rows.length, followBottom, isVisible, virtualizer])

  const onVisibleMessageRef = useRef(onVisibleMessage)
  onVisibleMessageRef.current = onVisibleMessage
  useEffect(() => {
    const root = scrollRef.current
    if (!isVisible || !root || !onVisibleMessageRef.current) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const check = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (document.visibilityState !== 'visible' || !document.hasFocus()) return
        const bounds = root.getBoundingClientRect()
        const visible: Array<{ id: string; fromMe: boolean; bottom: number }> = []
        for (const element of root.querySelectorAll<HTMLElement>('[data-index]')) {
          const row = rows[Number(element.dataset.index)]
          const rect = element.getBoundingClientRect()
          if (row?.kind !== 'message') continue
          const message = row.group.messages[row.messageIndex]
          if (message && message.kind !== 'call')
            visible.push({ id: message.id, fromMe: message.fromMe, bottom: rect.bottom })
        }
        const lastId = newestVisibleIncoming(visible, bounds.top, bounds.bottom)
        if (lastId) onVisibleMessageRef.current?.(lastId)
      }, 300)
    }
    const observer = new IntersectionObserver(check, { root, threshold: [0, 1] })
    root.querySelectorAll('[data-index]').forEach((element) => observer.observe(element))
    root.addEventListener('scroll', check, { passive: true })
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    check()
    return () => {
      clearTimeout(timer)
      observer.disconnect()
      root.removeEventListener('scroll', check)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [isVisible, rows, scrollRef, visibleRowKeys])
  const renderRow = (row: MessageListRow) =>
    row.kind === 'date' ? (
      <div className="flex items-center gap-3 pt-2 pb-3" role="separator" aria-label={row.date}>
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
        <span className="rounded-full border border-border bg-card px-3 py-1 text-[11px] font-semibold text-muted-foreground">
          {row.date}
        </span>
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
      </div>
    ) : row.kind === 'typing' ? (
      <TypingIndicator
        isGroup={isGroup}
        senderLabel={senderLabel}
        senderAvatarUrl={senderAvatarUrl}
        userCount={typingUserCount}
        names={typingNames}
      />
    ) : row.group.messages[row.messageIndex].kind === 'call' ? (
      <CallCard
        message={row.group.messages[row.messageIndex]}
        conversationId={conversationId}
        currentUserId={currentUserId}
        peerName={senderLabel}
        peerAvatar={senderAvatarUrl}
        onDeleteForMe={handleDeleteForMe}
        pending={Boolean(pendingRemoval[row.group.messages[row.messageIndex].id])}
        highlighted={row.key === highlightedMessage}
      />
    ) : (
      <MessageRowView
        conversationId={conversationId}
        group={row.group}
        messageIndex={row.messageIndex}
        senderLabel={senderLabel}
        senderAvatarUrl={senderAvatarUrl}
        currentUserId={currentUserId}
        isGroup={isGroup}
        onOpenLightbox={setLightboxAttachment}
        onOpenDocument={setDocumentAttachment}
        onRevoke={handleRevokeMessage}
        onDeleteForMe={handleDeleteForMe}
        onEdit={handleEditMessage}
        onReact={handleReactMessage}
        onForward={handleForwardMessage}
        onReply={onReply}
        onJumpToMessage={onJumpToMessage}
        onOpenStoryReply={onOpenStoryReply}
        highlighted={row.key === highlightedMessage}
        onRetryMessage={onRetryMessage}
        pendingAction={pendingRemoval[row.group.messages[row.messageIndex].id]}
      />
    )

  return (
    <>
      <div
        className="relative w-full"
        style={virtualRows.length ? { height: virtualizer.getTotalSize() } : undefined}
      >
        {virtualRows.length === 0 && rows.length > 0
          ? rows.map((row, index) => (
              <div
                key={row.key}
                data-index={index}
                className={
                  row.kind === 'message' && row.messageIndex === row.group.messages.length - 1
                    ? 'pb-2'
                    : 'pb-0'
                }
              >
                {renderRow(row)}
              </div>
            ))
          : virtualRows.map((virtualRow) => {
              const row = rows[virtualRow.index]
              return (
                <div
                  key={virtualRow.key}
                  ref={virtualizer.measureElement}
                  data-index={virtualRow.index}
                  className="absolute top-0 left-0 w-full"
                  style={{ transform: `translateY(${virtualRow.start}px)` }}
                >
                  <div
                    className={
                      row.kind === 'message' && row.messageIndex === row.group.messages.length - 1
                        ? 'pb-2'
                        : 'pb-0'
                    }
                  >
                    {renderRow(row)}
                  </div>
                </div>
              )
            })}
      </div>
      <ImageLightboxModal
        attachment={lightboxAttachment}
        onClose={() => setLightboxAttachment(null)}
      />
      <DocumentPreviewModal
        attachment={documentAttachment}
        onClose={() => setDocumentAttachment(null)}
      />
      <ForwardMessageModal
        open={Boolean(forwardingMessage)}
        onOpenChange={(open) => !open && setForwardingMessage(null)}
        message={forwardingMessage}
        currentConversationId={conversationId}
      />
    </>
  )
})
