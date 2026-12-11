import { CALL_MEDIA } from '@/features/call/constants'
import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, Phone, PhoneOff, Users, Video } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { UserAvatar } from '@/components/common/UserAvatar'
import { useConversationQuery } from '@/features/conversation/hooks/useConversations'
import { useOptionalGroupCall } from '../context/group-call-context'

export function GroupIncomingCallModal() {
  const group = useOptionalGroupCall()
  const incoming = group?.incoming
  const { t } = useTranslation()
  const conversation = useConversationQuery(incoming?.conversationId ?? null, Boolean(incoming))
  const [now, setNow] = useState(Date.now)
  const returnFocusRef = useRef<HTMLElement | null>(null)
  const callId = incoming?.callId
  const expiresAt = incoming?.ringExpiresAt
  const sync = group?.sync
  useEffect(() => {
    if (!callId || !expiresAt) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    const expiry = setTimeout(
      () => {
        void sync?.().catch(() => undefined)
      },
      Math.max(0, Date.parse(expiresAt) - Date.now()),
    )
    return () => {
      clearInterval(timer)
      clearTimeout(expiry)
    }
  }, [callId, expiresAt, sync])
  if (!group || !incoming || window.location.pathname.includes('/call/')) {
    return <Dialog open={false} />
  }
  const pending = group.pending === incoming.callId
  const expired = Date.parse(incoming.ringExpiresAt) <= now
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        aria-label={t('groupCall.incoming')}
        onOpenAutoFocus={() => {
          returnFocusRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusRef.current?.focus()
        }}
        className="inset-0 flex max-w-none sm:max-w-none translate-x-0 translate-y-0 items-center justify-center gap-0 rounded-none border-0 bg-black/20 p-4 shadow-none backdrop-blur-md"
      >
        <div
          className="relative flex w-full max-w-sm flex-col items-center overflow-hidden rounded-[2rem] border border-white/10 bg-gradient-to-b from-[#11271c] to-[#08130d] px-7 py-8 text-center text-white shadow-[0_32px_100px_-24px_rgba(0,0,0,0.8)]"
          aria-busy={pending}
        >
          <div
            className="pointer-events-none absolute -top-24 size-64 rounded-full bg-emerald-400/10 blur-3xl"
            aria-hidden="true"
          />
          <span className="relative mb-7 inline-flex items-center gap-2 text-[10px] font-semibold tracking-[0.2em] text-emerald-200/65 uppercase">
            <Users className="size-3.5" aria-hidden="true" />
            {t('groupCall.label')}
          </span>
          <div className="relative mb-6">
            <span
              className="absolute -inset-3 rounded-[2rem] border border-emerald-300/10 motion-safe:animate-pulse"
              aria-hidden="true"
            />
            <UserAvatar
              size={96}
              name={conversation.data?.name ?? t('groupCall.fallbackName')}
              src={conversation.data?.avatarUrl}
              square
              className="relative rounded-3xl ring-1 ring-white/15 shadow-xl"
            />
          </div>
          <h2 className="relative max-w-full truncate text-2xl font-semibold tracking-tight">
            {conversation.data?.name ?? t('groupCall.fallbackName')}
          </h2>
          <p className="mt-2 text-sm text-white/70">
            {t('groupCall.callerInvites', {
              name: incoming.caller.fullName || incoming.caller.username,
            })}
          </p>
          <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/55">
            {incoming.media === CALL_MEDIA.VIDEO ? (
              <Video className="size-3.5" aria-hidden="true" />
            ) : (
              <Phone className="size-3.5" aria-hidden="true" />
            )}
            {t(
              incoming.media === CALL_MEDIA.VIDEO
                ? 'chat.incomingVideoCall'
                : 'chat.incomingVoiceCall',
            )}
          </p>
          {Boolean(group.syncError) && (
            <p role="alert" className="mt-3 text-sm text-amber-300">
              {t('groupCall.unconfirmed')}
            </p>
          )}
          <div className="mt-8 flex w-full items-start justify-center gap-14">
            <div className="flex w-20 flex-col items-center gap-2.5">
              <button
                type="button"
                aria-label={t(pending ? 'groupCall.pending' : 'chat.callDecline')}
                title={t('chat.callDecline')}
                className="grid size-16 cursor-pointer place-items-center rounded-full bg-red-500 text-white shadow-[0_12px_32px_-10px_rgba(239,68,68,0.6)] ring-1 ring-red-300/30 transition hover:bg-red-400 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/70 active:scale-95 disabled:cursor-wait disabled:opacity-40"
                disabled={pending}
                onClick={() => void group.reject(incoming.callId)}
              >
                {pending ? (
                  <LoaderCircle className="size-6 animate-spin" aria-hidden="true" />
                ) : (
                  <PhoneOff className="size-6" aria-hidden="true" />
                )}
              </button>
              <span className="text-[11px] font-medium text-white/60">{t('chat.callDecline')}</span>
            </div>
            <div className="flex w-20 flex-col items-center gap-2.5">
              <button
                type="button"
                aria-label={t('chat.callAccept')}
                title={t('chat.callAccept')}
                className="grid size-16 cursor-pointer place-items-center rounded-full bg-emerald-500 text-white shadow-[0_12px_32px_-10px_rgba(16,185,129,0.6)] ring-1 ring-emerald-300/30 transition hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/70 active:scale-95 disabled:cursor-wait disabled:opacity-40"
                disabled={pending || expired}
                onClick={() =>
                  group.open(
                    incoming.conversationId,
                    incoming.media === CALL_MEDIA.VIDEO ? 'video' : 'voice',
                    'accept',
                    incoming.callId,
                  )
                }
              >
                {incoming.media === CALL_MEDIA.VIDEO ? (
                  <Video className="size-7" aria-hidden="true" />
                ) : (
                  <Phone className="size-7" aria-hidden="true" />
                )}
              </button>
              <span className="text-[11px] font-medium text-white/60">{t('chat.callAccept')}</span>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
