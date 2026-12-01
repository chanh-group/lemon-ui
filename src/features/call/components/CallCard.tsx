import { CallIcon as PhoneData, Video01Icon as VideoData } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { createIcon } from '@/components/icons/hugeIcon'
import { useCall } from '@/features/call/context/CallContext'
import { callOutcome, callOutcomeLabelKey } from '@/features/call/utils/history'
import type { ChatMessage } from '@/features/messaging/types/message.types'
import { cn } from '@/lib/utils'
import { UserAvatar } from '@/components/common/UserAvatar'

const Phone = createIcon(PhoneData)
const Video = createIcon(VideoData)

export function CallCard({
  message,
  conversationId,
  currentUserId,
  peerName,
  peerAvatar,
  onDeleteForMe,
  pending,
  highlighted,
}: {
  message: ChatMessage
  conversationId?: string
  currentUserId?: string
  peerName: string
  peerAvatar?: string | null
  onDeleteForMe?: (messageId: string) => void
  pending?: boolean
  highlighted?: boolean
}) {
  const { t } = useTranslation()
  const { startCall } = useCall()
  const call = message.call
  const direction =
    call && currentUserId ? (call.callerId === currentUserId ? 'outgoing' : 'incoming') : null
  const outcome = call && currentUserId ? callOutcome(call, currentUserId) : null
  const Media = call?.media === 'VIDEO' ? Video : Phone
  const duration =
    call &&
    Math.floor(call.durationSecs / 60) + ':' + String(call.durationSecs % 60).padStart(2, '0')

  return (
    <div
      data-message-id={message.id}
      aria-busy={pending || undefined}
      className={cn(
        'my-1 flex w-full items-end gap-2 text-sm',
        message.fromMe ? 'justify-end' : 'justify-start',
      )}
    >
      {!message.fromMe && (
        <UserAvatar name={peerName} src={peerAvatar} className="size-7 shrink-0" />
      )}
      <div className={cn('flex max-w-[min(80%,22rem)] flex-col', message.fromMe && 'items-end')}>
        <div
          className={cn(
            'rounded-2xl px-3 py-2',
            message.fromMe
              ? 'rounded-br-sm bg-secondary'
              : 'rounded-bl-sm border border-border bg-card',
            highlighted && 'ring-2 ring-primary',
            pending && 'opacity-60',
          )}
        >
          <p className="flex items-center gap-2 font-medium">
            <Media className="size-4 shrink-0 text-primary" aria-hidden="true" />
            {call
              ? t(call.media === 'VIDEO' ? 'chat.callVideoLabel' : 'chat.callVoiceLabel')
              : t('chat.callUnavailable')}
          </p>
          {direction && outcome && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(callOutcomeLabelKey(outcome, direction))}
              {outcome === 'answered' && ` · ${t('chat.callDuration')}: ${duration}`}
            </p>
          )}
          <button
            type="button"
            disabled={!call || !conversationId || !currentUserId || pending}
            onClick={() => {
              if (!call || !conversationId) return
              startCall({
                conversationId,
                media: call.media === 'VIDEO' ? 'video' : 'voice',
                peerName,
                peerAvatar,
              })
            }}
            className="mt-1 text-xs font-medium text-primary disabled:opacity-50"
          >
            {t('chat.callBack', { name: peerName })}
          </button>
        </div>
        <div className="mt-0.5 flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
          <time dateTime={message.createdAt}>{message.time}</time>
          {onDeleteForMe && (
            <button
              type="button"
              disabled={pending}
              onClick={() => onDeleteForMe(message.id)}
              className="hover:text-destructive disabled:opacity-50"
            >
              {pending ? t('chat.deletingMessage') : t('chat.deleteForMe')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
