import { describe, it, expect } from 'vitest'
import { GroupCallState, groupCallPhase } from './groupCallState'
import { groupCallSnapshotSchema, isGroupCall } from '../types/group-call.types'
import { groupSnapshot, ids, syncResult } from '../testing/groupFixtures'
import { mapCallEntry } from '../hooks/useCallHistory'

describe('group snapshot reconciliation', () => {
  it.each(['INVITED', null] as const)(
    'does not treat viewer state %s as a departure',
    (myState) => {
      expect(groupCallPhase(groupSnapshot({ myState }))).toBe('loading')
      expect(groupCallPhase(groupSnapshot({ myState }), true)).toBe('loading')
    },
  )
  it.each(['INVITED', 'LEFT', 'MISSED', 'DECLINED', null] as const)(
    'keeps viewer state %s connecting during Accept or Join',
    (myState) => {
      expect(groupCallPhase(groupSnapshot({ myState }), false, true)).toBe('connecting')
    },
  )
  it('parses ISO wire dates and strips credentials, and accepts legacy direct without kind', () => {
    expect(
      groupCallSnapshotSchema.parse({ ...groupSnapshot(), livekit: { token: 'secret' } }),
    ).not.toHaveProperty('livekit')
    expect(isGroupCall({ id: ids.call, status: 'COMPLETED' })).toBe(false)
    expect(
      groupCallSnapshotSchema.safeParse({ ...groupSnapshot(), roster: undefined, participants: [] })
        .success,
    ).toBe(false)
  })
  it('never reopens a call after ended arrives before a REST/ACK response', () => {
    const store = new GroupCallState()
    store.end({ kind: 'GROUP', callId: ids.call, conversationId: ids.conversation })
    store.apply(groupSnapshot({ myState: 'ACCEPTED', myJoinAttemptId: ids.attempt }))
    expect(store.calls.has(ids.call)).toBe(false)
    store.apply(groupSnapshot({ status: 'COMPLETED', endReason: 'HOST_ENDED' }))
    store.apply(groupSnapshot())
    expect(store.calls.get(ids.call)?.status).toBe('COMPLETED')
  })
  it('stops the old attempt without preventing Join again with a new attempt', () => {
    const store = new GroupCallState()
    store.stopAttempt(ids.oldAttempt)
    store.apply(groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt }))
    store.apply(groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.oldAttempt }))
    expect(store.calls.get(ids.call)?.myJoinAttemptId).toBe(ids.attempt)
  })
  it('merges active, invitation and known calls and makes unavailable calls inaccessible', () => {
    const store = new GroupCallState()
    store.reconcile(syncResult(groupSnapshot()))
    expect(store.calls.size).toBe(1)
    store.reconcile({ ...syncResult(), unavailableCallIds: [ids.call] })
    store.apply(groupSnapshot())
    expect(store.calls.size).toBe(0)
    expect(store.unavailable.has(ids.call)).toBe(true)
  })
  it('keeps ACCEPTED connecting even when the rest of the group is active', () => {
    expect(groupCallPhase(groupSnapshot({ myState: 'ACCEPTED', status: 'GROUP_ACTIVE' }))).toBe(
      'connecting',
    )
    expect(groupCallPhase(groupSnapshot({ myState: 'JOINED' }))).toBe('waiting')
    expect(groupCallPhase(groupSnapshot({ myState: 'JOINED', status: 'GROUP_ACTIVE' }))).toBe(
      'active',
    )
    expect(groupCallPhase(groupSnapshot({ myState: 'ACCEPTED' }), true)).toBe('connecting')
    expect(groupCallPhase(groupSnapshot({ myState: 'LEFT' }), true)).toBe('left')
    expect(groupCallPhase(groupSnapshot({ status: 'COMPLETED' }), false, true)).toBe('ended')
  })
  it('does not label an invited or missed viewer answered because others connected', () => {
    const entry = mapCallEntry(
      groupSnapshot({
        status: 'COMPLETED',
        myState: 'MISSED',
        answeredAt: '2026-12-08T10:00:10.000Z',
        endReason: 'HOST_ENDED',
      }),
      ids.me,
    )
    expect(entry).toMatchObject({
      callKind: 'GROUP',
      kind: 'video',
      peerId: ids.conversation,
      name: '',
      outcome: 'missed',
    })
  })
})
