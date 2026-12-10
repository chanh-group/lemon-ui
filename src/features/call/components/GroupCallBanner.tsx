import { CALL_MEDIA } from '@/features/call/constants'
import { useTranslation } from 'react-i18next'
import { useOptionalGroupCall } from '../context/group-call-context'
import { isParticipating } from '../types/group-call.types'

export function GroupCallBanner({ conversationId }: { conversationId: string }) {
  const group = useOptionalGroupCall()
  const { t } = useTranslation()
  const call =
    group &&
    [...group.store.calls.values()].find(
      (value) => value.conversationId === conversationId && value.status !== 'COMPLETED',
    )
  if (!call || !['ALLOWED', 'ALREADY_PARTICIPATING'].includes(call.joinEligibility)) return null
  return (
    <aside className="flex items-center justify-between gap-3 border-b border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm">
      <span>{t('groupCall.banner', { count: call.joinedCount })}</span>
      <button
        className="shrink-0 rounded-full bg-emerald-600 px-4 py-2 font-semibold text-white"
        onClick={() =>
          group?.open(
            conversationId,
            call.media === CALL_MEDIA.VIDEO ? 'video' : 'voice',
            isParticipating(call) ? 'resume' : 'join',
            call.callId,
          )
        }
      >
        {t(isParticipating(call) ? 'groupCall.return' : 'groupCall.join')}
      </button>
    </aside>
  )
}
