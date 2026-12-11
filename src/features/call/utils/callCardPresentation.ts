import type { CallMessageDetails } from '@/features/messaging/types/message.types'
import { callOutcome, callOutcomeLabelKey } from './history'
import { formatCallDuration } from './callDuration'

type Presentation = {
  tone: 'positive' | 'negative' | 'neutral'
  labelKey?: string
  duration?: string
  count?: number
}

export function callCardPresentation(
  call: CallMessageDetails | undefined,
  viewerId?: string,
): Presentation {
  if (!call) return { tone: 'neutral' }
  if ('kind' in call) {
    if (call.status !== 'COMPLETED') {
      return { tone: 'neutral', labelKey: 'groupCall.banner', count: call.joinedCount }
    }
    if (call.answeredAt)
      return { tone: 'positive', duration: formatCallDuration(call.durationSecs) }
    const labels: Partial<Record<NonNullable<typeof call.endReason>, string>> = {
      CANCELLED_BEFORE_ACTIVE: 'chat.callCancelledHistory',
      NO_ANSWER_TIMEOUT: 'chat.callNoAnswerHistory',
      SYSTEM_FAILURE: 'chat.callFailedHistory',
    }
    const labelKey = call.endReason ? labels[call.endReason] : undefined
    return { tone: labelKey ? 'negative' : 'neutral', labelKey: labelKey ?? 'groupCall.ended' }
  }
  if (!viewerId) return { tone: 'neutral' }
  const outcome = callOutcome(call, viewerId)
  if (outcome === 'answered')
    return { tone: 'positive', duration: formatCallDuration(call.durationSecs) }
  return {
    tone: outcome === 'ongoing' ? 'neutral' : 'negative',
    labelKey: callOutcomeLabelKey(outcome, call.callerId === viewerId ? 'outgoing' : 'incoming'),
  }
}
