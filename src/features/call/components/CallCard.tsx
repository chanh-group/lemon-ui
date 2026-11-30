import { CallIcon as PhoneData, Video01Icon as VideoData } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { createIcon } from '@/components/icons/hugeIcon'
import { useCall } from '@/features/call/context/CallContext'
import { callOutcome, callOutcomeLabelKey } from '@/features/call/utils/history'
import type { ChatMessage } from '@/features/messaging/types/message.types'
import { cn } from '@/lib/utils'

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
        'mx-auto my-2 w-full max-w-sm rounded-2xl border border-border bg-card p-4 text-sm',
        highlighted && 'bg-primary/15',
      )}
    >
      <div className="flex items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-primary">
          <Media className="size-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {call
              ? t(call.media === 'VIDEO' ? 'chat.callVideoLabel' : 'chat.callVoiceLabel')
              : t('chat.callUnavailable')}
          </p>
          {direction && outcome && (
            <p className="text-xs text-muted-foreground">
              {t(direction === 'incoming' ? 'chat.incomingCall' : 'chat.outgoingCall')}
              {' · '}
              {t(callOutcomeLabelKey(outcome, direction))}
            </p>
          )}
          {outcome === 'answered' && (
            <p className="text-xs text-muted-foreground">
              {t('chat.callDuration')}: {duration}
            </p>
          )}
        </div>
        <time className="self-start text-xs text-muted-foreground" dateTime={message.createdAt}>
          {message.time}
        </time>
      </div>
      <div className="mt-3 flex items-center justify-end gap-3 border-t border-border pt-3">
        {onDeleteForMe && (
          <button
            type="button"
            disabled={pending}
            onClick={() => onDeleteForMe(message.id)}
            className="text-xs text-muted-foreground hover:text-destructive disabled:opacity-50"
          >
            {pending ? t('chat.deletingMessage') : t('chat.deleteForMe')}
          </button>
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
          className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {t('chat.callBack', { name: peerName })}
        </button>
      </div>
    </div>
  )
}
