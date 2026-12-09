import { GROUP_CALL } from '../constants'
import {
  isGroupCall,
  type GroupCallSnapshot,
  type CallSyncResponse,
  type GroupEventPayload,
  type GroupParticipantState,
  type GroupCallSummary,
  isParticipating,
} from '../types/group-call.types'

/** All REST, ACK and realtime changes pass through this session-scoped store. */
export class GroupCallState {
  calls = new Map<string, GroupCallSnapshot>()
  receivedAt = new Map<string, number>()
  unavailable = new Set<string>()
  terminal = new Map<string, GroupEventPayload>()
  stoppedAttempts = new Set<string>()
  known = new Map<string, number>()
  revision = 0
  listeners = new Set<() => void>()
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  getRevision = () => this.revision
  notify() {
    this.revision++
    this.listeners.forEach((listener) => listener())
  }
  track(id: string) {
    this.known.set(id, Date.now())
    if (this.known.size > GROUP_CALL.MAX_KNOWN_IDS)
      this.known.delete(this.known.keys().next().value!)
  }
  apply(call: GroupCallSnapshot) {
    if (this.unavailable.has(call.callId)) return this.calls.get(call.callId)
    this.track(call.callId)
    const ended = this.terminal.get(call.callId)
    if (ended && call.status !== 'COMPLETED') return this.calls.get(call.callId)
    for (const member of call.roster) {
      if (member.joinAttemptId && ['LEFT', 'MISSED'].includes(member.state))
        this.stoppedAttempts.add(member.joinAttemptId)
    }
    if (
      call.status !== 'COMPLETED' &&
      call.myJoinAttemptId &&
      this.stoppedAttempts.has(call.myJoinAttemptId) &&
      ['ACCEPTED', 'JOINED', 'RECONNECTING'].includes(call.myState ?? '')
    )
      return this.calls.get(call.callId)
    const previous = this.calls.get(call.callId)
    if (previous && call.status !== 'COMPLETED') {
      // A REST/ACK started before a participant event must not undo that join.
      const keepJoined = (
        before: GroupParticipantState | null,
        after: GroupParticipantState | null,
      ) => (before === 'JOINED' || before === 'RECONNECTING') && after === 'ACCEPTED'
      const keepSelf =
        previous.myJoinAttemptId &&
        ((!call.myJoinAttemptId && call.myState === 'INVITED') ||
          (previous.myJoinAttemptId !== call.myJoinAttemptId &&
            call.myJoinAttemptId &&
            this.stoppedAttempts.has(call.myJoinAttemptId)) ||
          (previous.myJoinAttemptId === call.myJoinAttemptId &&
            keepJoined(previous.myState, call.myState)))
      call = {
        ...call,
        ...(previous.status === 'GROUP_ACTIVE' && call.status === 'GROUP_INIT'
          ? { status: previous.status, answeredAt: previous.answeredAt }
          : {}),
        ...(keepSelf
          ? {
              myState: previous.myState,
              myJoinAttemptId: previous.myJoinAttemptId,
              joinEligibility: previous.joinEligibility,
            }
          : {}),
        roster: call.roster.map((member) => {
          const before = previous.roster.find((row) => row.userId === member.userId)
          if (!before) return member
          if (before.joinAttemptId && !member.joinAttemptId && member.state === 'INVITED')
            return before
          if (
            member.joinAttemptId &&
            before.joinAttemptId !== member.joinAttemptId &&
            this.stoppedAttempts.has(member.joinAttemptId)
          )
            return before
          if (
            member.joinAttemptId &&
            this.stoppedAttempts.has(member.joinAttemptId) &&
            ['ACCEPTED', 'JOINED', 'RECONNECTING'].includes(member.state)
          )
            return before
          return before.joinAttemptId === member.joinAttemptId &&
            keepJoined(before.state, member.state)
            ? before
            : member
        }),
      }
      // Preserve the count when the incoming response still predates a join event.
      call.joinedCount = Math.max(
        call.joinedCount,
        call.roster.filter((member) => member.state === 'JOINED').length,
      )
    }
    if (call.status === 'COMPLETED')
      this.terminal.set(call.callId, {
        kind: 'GROUP',
        callId: call.callId,
        conversationId: call.conversationId,
      })
    this.calls.set(call.callId, call)
    // Partial realtime updates retain the original server-clock measurement.
    if (!previous || previous.serverTime !== call.serverTime)
      this.receivedAt.set(call.callId, Date.now())
    this.notify()
    return call
  }
  update(summary: GroupCallSummary) {
    const call = this.calls.get(summary.callId)
    if (!call || call.conversationId !== summary.conversationId) return false
    this.apply({
      ...call,
      ...summary,
      roster: call.roster.map((member) => ({
        ...member,
        isHost: member.userId === summary.hostUserId,
      })),
    })
    return true
  }
  participant(event: GroupEventPayload, state: GroupParticipantState, userId: string) {
    const call = this.calls.get(event.callId)
    if (this.terminal.has(event.callId) || this.unavailable.has(event.callId)) return true
    if (!call || call.conversationId !== event.conversationId || !event.userId) return false
    const member = call.roster.find((row) => row.userId === event.userId)
    if (!member) return false
    const busy = ['ACCEPTED', 'JOINED', 'RECONNECTING'].includes(state)
    if (busy && !event.joinAttemptId) return false
    if (event.joinAttemptId && this.stoppedAttempts.has(event.joinAttemptId)) return true
    if (member.joinAttemptId !== event.joinAttemptId) {
      if (!busy || ['ACCEPTED', 'JOINED', 'RECONNECTING'].includes(member.state)) return true
    }
    if (
      member.state === state &&
      member.joinAttemptId === event.joinAttemptId &&
      !(state === 'JOINED' && call.status === 'GROUP_INIT')
    )
      return true
    if (state === 'ACCEPTED' && ['JOINED', 'RECONNECTING'].includes(member.state)) return true
    if (!busy && !event.joinAttemptId && member.joinAttemptId) return true
    if (['LEFT', 'MISSED'].includes(state) && event.joinAttemptId)
      this.stoppedAttempts.add(event.joinAttemptId)
    const joined = state === 'JOINED'
    const active =
      joined &&
      ((event.joinedCount ?? 0) >= 2 || (event.userId !== userId && isParticipating(call)))
    this.apply({
      ...call,
      status: active ? 'GROUP_ACTIVE' : call.status,
      answeredAt: active ? (call.answeredAt ?? event.joinedAt ?? null) : call.answeredAt,
      joinedCount: event.joinedCount ?? call.joinedCount,
      hostUserId: event.hostUserId !== undefined ? event.hostUserId : call.hostUserId,
      ...(event.userId === userId
        ? {
            myState: state,
            myJoinAttemptId: event.joinAttemptId ?? member.joinAttemptId,
            joinEligibility: busy ? 'ALREADY_PARTICIPATING' : 'ALLOWED',
            ...(event.reconnectExpiresAt ? { reconnectExpiresAt: event.reconnectExpiresAt } : {}),
          }
        : {}),
      roster: call.roster.map((row) => ({
        ...row,
        ...(event.hostUserId !== undefined ? { isHost: row.userId === event.hostUserId } : {}),
        ...(row.userId === event.userId
          ? {
              state,
              joinAttemptId: event.joinAttemptId ?? row.joinAttemptId,
              joinedAt: event.joinedAt ?? row.joinedAt,
              ...(busy ? { leftAt: null } : {}),
            }
          : {}),
      })),
    })
    return true
  }
  end(event: GroupEventPayload) {
    this.track(event.callId)
    this.terminal.set(event.callId, event)
    const previous = this.calls.get(event.callId)
    if (previous)
      this.calls.set(event.callId, {
        ...previous,
        status: 'COMPLETED',
        joinedCount: 0,
        hostUserId: null,
        endedAt: event.endedAt ?? previous.endedAt,
        endReason: (event.endReason as GroupCallSnapshot['endReason']) ?? previous.endReason,
        durationSecs: event.durationSecs ?? previous.durationSecs,
      })
    this.notify()
  }
  stopAttempt(attemptId: string) {
    this.stoppedAttempts.add(attemptId)
    this.notify()
  }
  remove(id: string) {
    this.unavailable.add(id)
    this.calls.delete(id)
    this.notify()
  }
  reconcile(result: CallSyncResponse) {
    for (const id of result.unavailableCallIds) this.remove(id)
    for (const call of [
      ...result.calls,
      ...result.invitations,
      ...(isGroupCall(result.activeCall) ? [result.activeCall] : []),
    ])
      this.apply(call)
  }
}

export function groupCallPhase(
  call: GroupCallSnapshot | undefined,
  sdkReconnecting = false,
  joinPending = false,
  mediaConnected = false,
) {
  if (!call) return 'loading'
  if (call.status === 'COMPLETED') return 'ended'
  if (mediaConnected && isParticipating(call)) return sdkReconnecting ? 'reconnecting' : 'active'
  if (call.myState === 'RECONNECTING') return 'reconnecting'
  if (call.myState === 'ACCEPTED') return 'connecting'
  if (call.myState === 'JOINED')
    return sdkReconnecting ? 'reconnecting' : call.status === 'GROUP_INIT' ? 'waiting' : 'active'
  // INVITED is the pre-Accept snapshot. Joining (including Join again) must not
  // render a departure while REST is still moving the viewer into ACCEPTED.
  if (joinPending) return 'connecting'
  if (call.myState === 'INVITED' || call.myState === null) return 'loading'
  return 'left'
}
