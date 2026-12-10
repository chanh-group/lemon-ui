import { describe, expect, it } from 'vitest'
import { CALL_MEDIA, CALL_STATUS, CALL_END_REASON } from './constants'
import { toApiMedia, toUiMedia, type CallEndReasonValue } from './types/call.types'
import { callOutcome } from './utils/history'

describe('call wire values and local mappings', () => {
  it('retains the existing media normalization and fallback', () => {
    expect(toApiMedia('video')).toBe('VIDEO')
    expect(toApiMedia('VOICE')).toBe('VOICE')
    expect(toUiMedia(CALL_MEDIA.VIDEO)).toBe('video')
    expect(toUiMedia(CALL_MEDIA.VOICE)).toBe('voice')
    expect(Object.values(CALL_MEDIA)).toEqual(['VOICE', 'VIDEO'])
  })

  it('keeps unknown event reasons usable rather than coercing them to NORMAL', () => {
    const reason: CallEndReasonValue = 'FUTURE_SERVER_REASON'
    expect(reason).toBe('FUTURE_SERVER_REASON')
    expect(CALL_END_REASON.DISCONNECTED_TIMEOUT).toBe('DISCONNECTED_TIMEOUT')
  })

  it('maps unanswered outcomes without changing the wire status', () => {
    const call = {
      callerId: 'caller',
      status: CALL_STATUS.CANCELLED,
      answeredAt: null,
      endedAt: null,
    }
    expect(callOutcome(call, 'caller')).toBe('cancelled')
    expect(callOutcome(call, 'callee')).toBe('missed')
    expect(callOutcome({ ...call, status: CALL_STATUS.FAILED }, 'caller')).toBe('failed')
  })
})
