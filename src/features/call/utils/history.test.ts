import { describe, expect, it } from 'vitest'
import { mapCallEntry } from '../hooks/useCallHistory'
import type { CallResponse } from '../types/call.types'
import { groupCallsByDay, groupCallsByPeerDay, localCallDay } from './history'

const callerId = 'caller'
const calleeId = 'callee'
const base: CallResponse = {
  id: 'call-1',
  conversationId: 'conv-1',
  callerId,
  calleeId,
  media: 'VIDEO',
  status: 'COMPLETED',
  startedAt: '2026-11-30T10:00:00Z',
  answeredAt: '2026-11-30T10:00:01Z',
  endedAt: '2026-11-30T10:00:01Z',
  durationSecs: 0,
  endReason: 'NORMAL',
  caller: { id: callerId, username: 'caller', fullName: 'Caller', avatarUrl: 'caller.png' },
  callee: { id: calleeId, username: 'callee', fullName: 'Callee', avatarUrl: 'callee.png' },
}

describe('call history mapping', () => {
  it('keeps video, peer identity and an answered call shorter than one second', () => {
    expect(mapCallEntry(base, callerId)).toMatchObject({
      direction: 'outgoing',
      outcome: 'answered',
      kind: 'video',
      name: 'Callee',
      avatarUrl: 'callee.png',
      peerId: calleeId,
      conversationId: 'conv-1',
      durationSecs: 0,
    })
    expect(mapCallEntry(base, calleeId)).toMatchObject({
      direction: 'incoming',
      name: 'Caller',
      avatarUrl: 'caller.png',
    })
  })

  it('does not present an unanswered COMPLETED call as answered', () => {
    expect(mapCallEntry({ ...base, answeredAt: null, durationSecs: 0 }, calleeId).outcome).toBe(
      'missed',
    )
  })

  it('merges calls from adjacent API pages into one local day', () => {
    const first = mapCallEntry(base, callerId)
    const second = { ...first, id: 'call-2', startedAt: '2026-11-30T11:00:00Z' }
    const groups = groupCallsByDay([first, second])
    expect(groups).toHaveLength(1)
    expect(groups[0].calls.map((call) => call.id)).toEqual(['call-1', 'call-2'])
    expect(groups[0].day).toBe(localCallDay(first.startedAt))
  })

  it('groups by both peer and local day while keeping latest-call order', () => {
    const first = mapCallEntry(base, callerId)
    const groups = groupCallsByPeerDay([
      first,
      { ...first, id: 'call-2', startedAt: '2026-11-30T09:00:00Z' },
      { ...first, id: 'call-3', peerId: 'other', name: 'Other' },
      { ...first, id: 'call-4', startedAt: '2026-11-29T10:00:00Z' },
    ])
    expect(groups.map((group) => group.calls.map((call) => call.id))).toEqual([
      ['call-1', 'call-2'],
      ['call-3'],
      ['call-4'],
    ])
  })
})
