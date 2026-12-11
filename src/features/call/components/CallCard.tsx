import { CALL_MEDIA, CALL_END_REASON } from '@/features/call/constants'
import { CallIcon as PhoneData, Video01Icon as VideoData } from '@hugeicons/core-free-icons'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createIcon } from '@/components/icons/hugeIcon'
import { useCall } from '@/features/call/context/CallContext'
import { callOutcome, callOutcomeLabelKey } from '@/features/call/utils/history'
import type { ChatMessage } from '@/features/messaging/types/message.types'
import { MessageReactionChips } from '@/features/messaging/components/conversation/MessageReactionChips'
import { cn } from '@/lib/utils'
import { UserAvatar } from '@/components/common/UserAvatar'
import { CallCardActionPill } from './CallCardActionPill'
import { useOptionalGroupCall } from '../context/group-call-context'

const Phone = createIcon(PhoneData)
const Video = createIcon(VideoData)
const ACTION_HOLD_MS = 350

export function CallCard({
  message,
  canCall = true,
  conversationId,
  currentUserId,
  peerName,
  peerAvatar,
  onReact,
  onDeleteForMe,
  pending,
  highlighted,
}: {
  canCall?: boolean
  message: ChatMessage
  conversationId?: string
  currentUserId?: string
  peerName: string
  peerAvatar?: string | null
  onReact?: (messageId: string, emoji: string) => void
  onDeleteForMe?: (messageId: string) => void
  pending?: boolean
  highlighted?: boolean
}) {
  const { t } = useTranslation()
  const { startCall } = useCall()
  const groupCall = useOptionalGroupCall()
  const [actionsRevealed, setActionsRevealed] = useState(false)
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const cancelHold = () => clearTimeout(holdTimer.current)
  useEffect(() => () => clearTimeout(holdTimer.current), [])

  const call = message.call
  const isGroup = Boolean(call && 'kind' in call && call.kind === 'GROUP')
  const groupOpen = isGroup && call?.status !== 'COMPLETED'
  const viewerId = currentUserId ?? (message.fromMe ? call?.callerId : call?.calleeId)
  const direction = call?.callerId === viewerId ? 'outgoing' : 'incoming'
  const outcome =
    call && viewerId && !isGroup
      ? callOutcome(
          call as import('@/features/messaging/types/message.types').DirectCallMessageDetails,
          viewerId,
        )
      : null
  const answered = outcome === 'answered'
  const outcomeColor =
    outcome === 'ongoing'
      ? 'text-muted-foreground'
      : answered
        ? 'text-brand-ink'
        : 'text-red-700 dark:text-red-400'
  const Media = call?.media === CALL_MEDIA.VIDEO ? Video : Phone
  const seconds = call?.durationSecs ?? 0
  const duration = [Math.floor(seconds / 60), seconds % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
  const participating =
    call && groupCall?.store.calls.get(call.id)?.joinEligibility === 'ALREADY_PARTICIPATING'
  const callbackLabel = groupOpen
    ? t(participating ? 'groupCall.return' : 'groupCall.join')
    : t('chat.callBack', { name: peerName })

  return (
    <div
      data-message-id={message.id}
      aria-busy={pending || undefined}
      className={cn(
        'group/call-card @container/call-row my-1 flex w-full items-end gap-2 text-sm',
        message.fromMe ? 'justify-end' : 'justify-start',
      )}
    >
      {!message.fromMe && (
        <UserAvatar name={peerName} src={peerAvatar} className="size-7 shrink-0" />
      )}
      <div className="flex min-w-0 items-start gap-1.5">
        <div
          className={cn(
            'flex min-w-0 max-w-[22rem] flex-col @min-[18rem]/call-row:min-w-42',
            isGroup && 'w-72',
            message.fromMe && 'items-end',
          )}
        >
          <div
            onTouchStart={(event) => {
              if (pending || (event.target instanceof Element && event.target.closest('button'))) {
                return
              }
              cancelHold()
              holdTimer.current = setTimeout(() => setActionsRevealed(true), ACTION_HOLD_MS)
            }}
            onTouchMove={cancelHold}
            onTouchEnd={cancelHold}
            onTouchCancel={cancelHold}
            className={cn(
              'flex w-full min-w-0 items-center gap-3 rounded-2xl px-3 py-2',
              message.fromMe
                ? 'rounded-br-sm bg-secondary'
                : 'rounded-bl-sm border border-border bg-card',
              highlighted && 'ring-2 ring-primary',
              pending && 'opacity-60',
            )}
          >
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-5 text-foreground">
                {call
                  ? t(
                      call.media === CALL_MEDIA.VIDEO
                        ? 'chat.callVideoLabel'
                        : 'chat.callVoiceLabel',
                    )
                  : t('chat.callUnavailable')}
              </p>
              {outcome && (
                <p className={cn('mt-0.5 text-xs leading-4 tabular-nums', outcomeColor)}>
                  {answered ? (
                    <>
                      <span className="sr-only">{t('chat.callDuration')} </span>
                      {duration}
                    </>
                  ) : (
                    t(
                      call?.endReason === CALL_END_REASON.CONTACT_UNAVAILABLE
                        ? 'chat.contactUnavailable'
                        : callOutcomeLabelKey(outcome, direction),
                    )
                  )}
                </p>
              )}
              {isGroup && call && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {groupOpen
                    ? t('groupCall.banner', { count: 'joinedCount' in call ? call.joinedCount : 0 })
                    : t('groupCall.ended')}
                  {call.answeredAt ? ` · ${duration}` : ''}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={
                !call || !conversationId || !currentUserId || pending || (!isGroup && !canCall)
              }
              aria-label={callbackLabel}
              title={callbackLabel}
              onClick={() => {
                if (!call || !conversationId || (!isGroup && !canCall)) return
                if (isGroup) {
                  groupCall?.open(
                    conversationId,
                    call.media === CALL_MEDIA.VIDEO ? 'video' : 'voice',
                    groupOpen ? 'join' : 'start',
                    groupOpen ? call.id : undefined,
                  )
                  return
                }
                startCall({
                  conversationId,
                  media: call.media === CALL_MEDIA.VIDEO ? 'video' : 'voice',
                  peerName,
                  peerAvatar,
                })
              }}
              className="group/callback grid size-11 shrink-0 place-items-center rounded-full text-brand-ink outline-none disabled:opacity-50"
            >
              <span className="grid size-9 place-items-center rounded-full border border-border bg-card transition-colors group-hover/callback:bg-muted group-focus-visible/callback:ring-2 group-focus-visible/callback:ring-brand-ink">
                <Media className="size-4.5" aria-hidden="true" />
              </span>
            </button>
          </div>
          <MessageReactionChips
            reactions={message.reactions}
            currentUserId={currentUserId}
            disabled={pending}
            onSelect={onReact && ((emoji) => onReact(message.id, emoji))}
          />
          <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
            <time dateTime={message.createdAt}>{message.time}</time>
            {pending && <span role="status">{t('chat.deletingMessage')}</span>}
          </div>
        </div>
        <CallCardActionPill
          messageId={message.id}
          onReact={onReact}
          onDeleteForMe={onDeleteForMe}
          pending={pending}
          revealed={actionsRevealed}
          align={message.fromMe ? 'end' : 'start'}
          className={message.fromMe ? 'order-first' : undefined}
        />
      </div>
    </div>
  )
}
