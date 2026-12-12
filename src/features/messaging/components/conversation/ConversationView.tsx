import type { StoryAvatarState } from '@/features/story/constants'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ArrowDown01Icon as ArrowDownData } from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
import { SeasonalBackdrop } from '@/components/common/SeasonalBackdrop'
const ArrowDown = createIcon(ArrowDownData)
import type {
  ChatMessage,
  DayGroup,
  MessageAttachmentInput,
} from '@/features/messaging/types/message.types'
import type { Conversation } from '@/features/conversation/types/conversation.types'
import { ConversationHeader } from './ConversationHeader'
import { GroupCallBanner } from '@/features/call/components/GroupCallBanner'
import { ConversationInfoPanel } from './ConversationInfoPanel'
import { MessageList, type MessageListHandle } from './MessageList'
import { MessageComposer, type PendingFile } from './MessageComposer'
import type { MessageScrollPosition } from '@/features/messaging/utils/messageScrollPosition'
import { clearConversationDraft } from '@/features/messaging/utils/draftStore'
import { isImage, isVideo } from '@/features/file/utils/fileTypes'
import { ERROR_CODES } from '@/infrastructure/api/error-codes'
import { ApiError } from '@/infrastructure/api/errors'

interface ConversationViewProps {
  conversation: Conversation
  isVisible: boolean
  groups: DayGroup[]
  messagesLoading: boolean
  messagesError?: string
  onRetryMessages: () => void
  hasOlderMessages: boolean
  isLoadingOlderMessages: boolean
  isFetchingMessages: boolean
  onLoadOlderMessages: () => Promise<unknown>
  hasNewerMessages: boolean
  isLoadingNewerMessages: boolean
  onLoadNewerMessages: () => Promise<unknown>
  hasLatest: boolean
  onLoadLatest: () => Promise<void>
  onVisibleMessage: (messageId: string) => void
  onRetryMessage: (messageId: string) => void
  restorePosition?: MessageScrollPosition
  onPositionChange: (position: MessageScrollPosition) => void
  onSend: (
    text: string,
    attachments?: MessageAttachmentInput[],
    pendingFiles?: PendingFile[],
    replyToId?: string | null,
    clientMsgId?: string,
    onUploadProgress?: (percent: number | null) => void,
  ) => Promise<boolean>
  isSending: boolean
  onBack?: () => void
  showBack: boolean
  typingUserCount?: number
  typingNames?: string[]
  onTypingStart?: () => void
  onTypingStop?: () => void
  onVoiceCall?: () => void
  onVideoCall?: () => void
  storyState?: StoryAvatarState
  onOpenStory?: () => void
  onOpenStoryReply?: (storyId: string) => void
  onLoadMessage?: (messageId: string) => Promise<void>
}

function replyChipLabel(
  replyingTo: ChatMessage,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (replyingTo.text) return replyingTo.text
  if (replyingTo.storyPreview) return t('chat.replyToStory')
  const att = replyingTo.attachments?.[0]
  if (!att) return t('chat.attachment')
  if (att.kind === 'IMAGE' || isImage(att.mimeType, att.fileName)) return t('chat.photo')
  if (att.kind === 'VIDEO' || isVideo(att.mimeType, att.fileName)) return t('chat.video')
  return t('chat.attachment')
}

export function ConversationView({
  conversation,
  isVisible,
  groups,
  messagesLoading,
  messagesError,
  onRetryMessages,
  hasOlderMessages,
  isLoadingOlderMessages,
  isFetchingMessages,
  onLoadOlderMessages,
  hasNewerMessages,
  isLoadingNewerMessages,
  onLoadNewerMessages,
  hasLatest,
  onLoadLatest,
  onVisibleMessage,
  onRetryMessage,
  restorePosition,
  onPositionChange,
  onSend,
  isSending,
  onBack,
  showBack,
  typingUserCount = 0,
  typingNames,
  onTypingStart,
  onTypingStop,
  onVoiceCall,
  onVideoCall,
  onOpenStory,
  storyState,
  onOpenStoryReply,
  onLoadMessage,
}: ConversationViewProps) {
  const { t } = useTranslation()
  const [initialRestorePosition] = useState(restorePosition)
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null)
  const [isInfoOpen, setIsInfoOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null)
  const setScrollContainerRef = useCallback((element: HTMLDivElement | null) => {
    scrollRef.current = element
    if (element) setScrollElement(element)
  }, [])
  const canSend =
    conversation.isGroup || Boolean(conversation.relationship?.permissions.sendMessage)
  const canCall = conversation.isGroup || Boolean(conversation.relationship?.permissions.startCall)
  const canType = conversation.isGroup || Boolean(conversation.relationship?.permissions.emitTyping)
  const messageListRef = useRef<MessageListHandle>(null)
  const [showJump, setShowJump] = useState(false)
  const [atBottom, setAtBottom] = useState(initialRestorePosition?.kind !== 'message')
  const [jumpPending, setJumpPending] = useState(false)
  const [targetMessageId, setTargetMessageId] = useState<string | null>(null)
  const targetRequest = useRef(0)
  const [jumpRequest, setJumpRequest] = useState(0)
  const handledJumpRequest = useRef(0)
  const atBottomRef = useRef(initialRestorePosition?.kind !== 'message')
  const olderRequestPending = useRef(false)
  const newerRequestPending = useRef(false)
  const lastUserScrollInput = useRef(0)
  const latestMessage = groups.at(-1)?.messages.at(-1)
  const previousLatestMessageId = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (
      latestMessage?.id &&
      previousLatestMessageId.current &&
      latestMessage.id !== previousLatestMessageId.current &&
      !latestMessage.fromMe
    ) {
      const el = scrollRef.current
      if (el && el.scrollHeight - el.scrollTop - el.clientHeight >= 120) setShowJump(true)
    }
    previousLatestMessageId.current = latestMessage?.id
  }, [latestMessage])

  const scrollToBottom = (smooth = true) => {
    messageListRef.current?.scrollToEnd(smooth ? 'smooth' : 'auto')
  }

  useLayoutEffect(() => {
    if (jumpRequest === handledJumpRequest.current || !hasLatest) return
    handledJumpRequest.current = jumpRequest
    scrollToBottom(false)
    atBottomRef.current = true
  }, [jumpRequest, hasLatest, groups])

  useLayoutEffect(() => {
    if (isVisible && atBottom && hasLatest) onPositionChange({ kind: 'bottom' })
  }, [isVisible, atBottom, hasLatest, onPositionChange])

  const goToLatest = async () => {
    if (jumpPending) return
    setJumpPending(true)
    try {
      if (!hasLatest) await onLoadLatest()
      atBottomRef.current = true
      setAtBottom(true)
      setShowJump(false)
      setJumpRequest((request) => request + 1)
    } catch {
      toast.error(t('chat.messagesLoadError'))
    } finally {
      setJumpPending(false)
    }
  }

  useLayoutEffect(() => {
    if (!targetMessageId) return
    if (messageListRef.current?.scrollToMessage(targetMessageId)) {
      setTargetMessageId(null)
      return
    }
    const timer = setTimeout(() => setTargetMessageId(null), 5000)
    return () => clearTimeout(timer)
  }, [targetMessageId, groups])

  const jumpToMessage = async (messageId: string) => {
    const request = ++targetRequest.current
    if (messageListRef.current?.scrollToMessage(messageId)) {
      atBottomRef.current = false
      setAtBottom(false)
      setShowJump(true)
      setTargetMessageId(null)
      return
    }
    try {
      if (!onLoadMessage) throw new Error('Message unavailable')
      await onLoadMessage(messageId)
      if (request === targetRequest.current) {
        atBottomRef.current = false
        setAtBottom(false)
        setShowJump(true)
        setTargetMessageId(messageId)
      }
    } catch (err: unknown) {
      if (request === targetRequest.current) {
        setTargetMessageId(null)
        if (
          err instanceof ApiError &&
          (err.status === 404 || err.code === ERROR_CODES.MESSAGE_NOT_FOUND)
        ) {
          toast.info(t('chat.replyUnavailableContent'))
          return
        }
        if (
          err instanceof ApiError &&
          (err.status === 403 || err.code === ERROR_CODES.NOT_PARTICIPANT)
        ) {
          return
        }
        toast.error(t('chat.messagesLoadError'))
      }
    }
  }

  const loadOlderMessages = () => {
    const el = scrollRef.current
    if (
      !el ||
      !hasOlderMessages ||
      isFetchingMessages ||
      olderRequestPending.current ||
      newerRequestPending.current
    )
      return

    olderRequestPending.current = true
    void onLoadOlderMessages()
      .catch(() => toast.error(t('chat.messagesLoadError')))
      .finally(() => {
        olderRequestPending.current = false
      })
  }

  const loadNewerMessages = () => {
    if (
      !hasNewerMessages ||
      isFetchingMessages ||
      isLoadingNewerMessages ||
      newerRequestPending.current ||
      olderRequestPending.current
    )
      return
    newerRequestPending.current = true
    void onLoadNewerMessages()
      .catch(() => toast.error(t('chat.messagesLoadError')))
      .finally(() => {
        newerRequestPending.current = false
      })
  }

  const lastScrollTop = useRef(0)
  const noteUserScrollInput = (event?: unknown) => {
    lastUserScrollInput.current = Date.now()
    // Đang ở mép trên mà cuộn lên tiếp: trình duyệt không phát sinh scroll event
    // (scrollTop đã là 0) nên phải tải trang cũ ngay tại đây, nếu không lịch sử
    // dừng lại sau trang đầu tiên chạm mép.
    const deltaY = (event as { deltaY?: number } | undefined)?.deltaY
    const el = scrollRef.current
    if (deltaY !== undefined && deltaY < 0 && el && el.scrollTop <= 0) {
      loadOlderMessages()
    }
  }

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el || !isVisible || el.clientHeight === 0) return
    const previousScrollTop = lastScrollTop.current
    lastScrollTop.current = el.scrollTop
    const scrollingUp = el.scrollTop < previousScrollTop
    const scrollingDown = el.scrollTop > previousScrollTop
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    const userInitiated = Date.now() - lastUserScrollInput.current < 500
    if (!userInitiated && !(nearBottom && hasLatest)) return
    if (nearBottom && hasLatest) onPositionChange({ kind: 'bottom' })
    else {
      const visibleMessage = messageListRef.current?.firstVisibleMessage()
      if (visibleMessage) onPositionChange(visibleMessage)
    }
    setShowJump(!nearBottom)
    if (atBottomRef.current !== nearBottom) {
      atBottomRef.current = nearBottom
      setAtBottom(nearBottom)
    }

    // Tải trước khi còn cách mép ~1.5 màn hình để trang kế tiếp về kịp,
    // tránh khựng khi người dùng cuộn tới cuối lịch sử đã có.
    const edgeThreshold = el.clientHeight * 1.5
    // Chỉ tải lịch sử khi người dùng thực sự cuộn lên. Nếu không, scroll
    // chương trình lúc mở chat (scrollTop = 0 khi nội dung ngắn hơn khung)
    // sẽ kích hoạt tải trang cũ liên tục và giữ viewport ở đầu lịch sử.
    if (userInitiated && scrollingUp && el.scrollTop < edgeThreshold) loadOlderMessages()

    if (
      userInitiated &&
      scrollingDown &&
      el.scrollHeight - el.scrollTop - el.clientHeight < edgeThreshold &&
      hasNewerMessages &&
      !isLoadingNewerMessages
    )
      loadNewerMessages()
  }

  const submit = async (
    text: string,
    attachments?: MessageAttachmentInput[],
    pendingFiles?: PendingFile[],
    replyToId?: string | null,
    clientMsgId?: string,
    onUploadProgress?: (percent: number | null) => void,
  ) => {
    if (
      (!text &&
        (!attachments || attachments.length === 0) &&
        (!pendingFiles || pendingFiles.length === 0)) ||
      isSending ||
      !canSend
    )
      return false
    const sent = await onSend(
      text,
      attachments,
      pendingFiles,
      replyToId ?? null,
      clientMsgId,
      onUploadProgress,
    )
    if (!sent) return false
    clearConversationDraft(conversation.id)
    setReplyingTo(null)
    await goToLatest()
    return true
  }

  // Group chats have no per-sender name here, so don't show the group name as the author.
  const replyDraftName = replyingTo
    ? replyingTo.fromMe
      ? t('chat.you')
      : (replyingTo.sender ?? (conversation.isGroup ? null : conversation.name))
    : null
  const displayedTypingUserCount = atBottom && hasLatest ? typingUserCount : 0

  return (
    <div className="relative flex h-full min-h-0 w-full min-w-0 flex-1 overflow-hidden">
      <section
        aria-label={t('chat.conversationWith', { name: conversation.name })}
        className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background"
      >
        <ConversationHeader
          conversation={conversation}
          onOpenStory={onOpenStory}
          storyState={storyState}
          showBack={showBack}
          onBack={onBack}
          onToggleInfo={() => setIsInfoOpen((prev) => !prev)}
          isInfoOpen={isInfoOpen}
          onVoiceCall={canCall ? onVoiceCall : undefined}
          onVideoCall={canCall ? onVideoCall : undefined}
        />
        {conversation.isGroup && <GroupCallBanner conversationId={conversation.id} />}

        {/* Keep floating controls outside the scrolling content. */}
        <div className="relative isolate flex min-h-0 flex-1 flex-col">
          <SeasonalBackdrop surface="chat" />
          <div
            ref={setScrollContainerRef}
            onScroll={handleScroll}
            onWheel={noteUserScrollInput}
            onTouchMove={noteUserScrollInput}
            onKeyDown={(event) => {
              if (
                ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(
                  event.key,
                )
              )
                noteUserScrollInput()
            }}
            className="relative min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6"
          >
            {!messagesLoading && !messagesError && hasOlderMessages && (
              <div className="py-2 text-center">
                <button
                  type="button"
                  onClick={loadOlderMessages}
                  disabled={isFetchingMessages}
                  className="rounded-full px-4 py-2 text-xs font-semibold text-brand-ink hover:bg-muted disabled:opacity-50"
                >
                  {isLoadingOlderMessages ? t('chat.pending') : t('chat.loadOlderMessages')}
                </button>
              </div>
            )}
            {messagesLoading ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('chat.pending')}</p>
            ) : messagesError ? (
              <div className="py-6 text-center text-sm">
                <p className="font-semibold text-destructive">{t('chat.messagesLoadError')}</p>
                <p className="mt-1 text-muted-foreground">{messagesError}</p>
                <button
                  type="button"
                  onClick={onRetryMessages}
                  className="mt-3 font-semibold text-brand-ink hover:underline"
                >
                  {t('common.retry')}
                </button>
              </div>
            ) : groups.length === 0 && displayedTypingUserCount === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                <span
                  className="mb-4 grid size-14 place-items-center rounded-full bg-primary/10 text-brand-ink"
                  aria-hidden="true"
                >
                  ✓
                </span>
                <h2 className="text-base font-semibold text-foreground">
                  {conversation.isGroup
                    ? t('chat.emptyGroupTitle')
                    : t('chat.newConnectionTitle', { name: conversation.name })}
                </h2>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                  {conversation.isGroup
                    ? t('chat.emptyGroupPrompt')
                    : t('chat.newConnectionPrompt')}
                </p>
              </div>
            ) : (
              <MessageList
                ref={messageListRef}
                groups={groups}
                senderLabel={conversation.name}
                senderAvatarUrl={
                  conversation.isGroup ? conversation.avatarUrl : conversation.partnerAvatar
                }
                scrollRef={scrollRef}
                scrollElement={scrollElement}
                isVisible={isVisible}
                conversationId={conversation.id}
                isGroup={conversation.isGroup}
                relationship={conversation.relationship}
                typingUserCount={displayedTypingUserCount}
                typingNames={typingNames}
                onReply={setReplyingTo}
                onJumpToMessage={(id) => void jumpToMessage(id)}
                onOpenStoryReply={onOpenStoryReply}
                followBottom={atBottom && hasLatest}
                onVisibleMessage={onVisibleMessage}
                onRetryMessage={onRetryMessage}
                restorePosition={restorePosition ?? initialRestorePosition}
              />
            )}
          </div>
          {(showJump || (!hasLatest && groups.length > 0)) && (
            <button
              type="button"
              onClick={() => void goToLatest()}
              disabled={jumpPending}
              aria-label={t('chat.jumpToLatest')}
              className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-brand-ink shadow-md transition-transform duration-150 hover:scale-105"
            >
              <ArrowDown className="size-3.5" aria-hidden="true" />
              {t('chat.jumpToLatest')}
            </button>
          )}
        </div>

        {canSend && replyingTo && (
          <div className="flex items-center gap-2 border-t border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
            {replyingTo.attachments?.[0]?.kind === 'IMAGE' && (
              <img
                src={replyingTo.attachments[0].previewUrl || replyingTo.attachments[0].downloadUrl}
                alt=""
                className="size-10 rounded object-cover"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-[11px]">
                {replyDraftName
                  ? t('chat.replyingTo', { name: replyDraftName })
                  : t('chat.replyMessage')}
              </p>
              <p className="truncate text-muted-foreground">{replyChipLabel(replyingTo, t)}</p>
            </div>
            <button
              type="button"
              onClick={() => setReplyingTo(null)}
              aria-label={t('chat.cancelReply')}
              className="rounded-lg p-2 hover:bg-muted"
            >
              ✕
            </button>
          </div>
        )}
        {!conversation.isGroup && !canSend && (
          <p
            role="status"
            className="border-t border-border px-4 py-3 text-sm text-muted-foreground"
          >
            {t(
              conversation.relationship?.state === 'BLOCKED_BY_ME'
                ? 'chat.directBlockedByMe'
                : conversation.relationship?.state === 'UNAVAILABLE'
                  ? 'chat.contactUnavailable'
                  : 'chat.directReadOnly',
            )}
          </p>
        )}
        {canSend && (
          <MessageComposer
            conversationId={conversation.id}
            onSubmit={submit}
            replyToId={replyingTo?.id}
            disabled={messagesLoading || Boolean(messagesError)}
            isSending={isSending}
            onTypingStart={canType ? onTypingStart : undefined}
            onTypingStop={canType ? onTypingStop : undefined}
          />
        )}
      </section>

      {isInfoOpen && (
        <ConversationInfoPanel
          conversation={conversation}
          groups={groups}
          onClose={() => setIsInfoOpen(false)}
        />
      )}
    </div>
  )
}
