import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { UserAvatar } from '@/components/common/UserAvatar'
import { useConversationQuery } from '@/features/conversation/hooks/useConversations'
import { useOptionalGroupCall } from '../context/group-call-context'

export function GroupIncomingCallModal() {
  const group = useOptionalGroupCall()
  const incoming = group?.incoming
  const { t } = useTranslation()
  const conversation = useConversationQuery(incoming?.conversationId ?? null, Boolean(incoming))
  const [now, setNow] = useState(Date.now)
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
  if (!group || !incoming || window.location.pathname.includes('/call/')) return null
  const pending = group.pending === incoming.callId
  const expired = Date.parse(incoming.ringExpiresAt) <= now
  return (
    <aside
      role="dialog"
      aria-modal="true"
      aria-label={t('groupCall.incoming')}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
    >
      <div
        className="flex w-full max-w-sm flex-col items-center rounded-3xl border border-white/15 bg-[#0b1610] p-7 text-center text-white shadow-2xl"
        aria-busy={pending}
      >
        <UserAvatar
          name={conversation.data?.name ?? t('groupCall.fallbackName')}
          src={conversation.data?.avatarUrl}
          square
          className="mb-5 size-24"
        />
        <h2 className="text-xl font-bold">
          {conversation.data?.name ?? t('groupCall.fallbackName')}
        </h2>
        <p className="mt-2 text-sm text-white/70">
          {t('groupCall.callerInvites', {
            name: incoming.caller.fullName || incoming.caller.username,
          })}
        </p>
        <p className="mt-2 text-xs text-white/55">
          {t(incoming.media === 'VIDEO' ? 'chat.incomingVideoCall' : 'chat.incomingVoiceCall')}
        </p>
        <p className="mt-2 text-xs text-white/55">
          {t('groupCall.ringRemaining', {
            count: Math.max(0, Math.ceil((Date.parse(incoming.ringExpiresAt) - now) / 1000)),
          })}
        </p>
        {Boolean(group.syncError) && (
          <p role="alert" className="mt-3 text-sm text-amber-300">
            {t('groupCall.unconfirmed')}
          </p>
        )}
        <div className="mt-6 flex gap-4">
          <button
            className="min-h-12 rounded-full bg-red-500 px-5 font-semibold disabled:opacity-40"
            disabled={pending}
            onClick={() => void group.reject(incoming.callId)}
          >
            {t(pending ? 'groupCall.pending' : 'chat.callDecline')}
          </button>
          <button
            className="min-h-12 rounded-full bg-emerald-500 px-5 font-semibold disabled:opacity-40"
            disabled={pending || expired}
            onClick={() =>
              group.open(
                incoming.conversationId,
                incoming.media === 'VIDEO' ? 'video' : 'voice',
                'accept',
                incoming.callId,
              )
            }
          >
            {t('chat.callAccept')}
          </button>
        </div>
      </div>
    </aside>
  )
}
