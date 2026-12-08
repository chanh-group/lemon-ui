import { GROUP_CALL } from '../constants'
import {
  isGroupCall,
  type GroupCallSnapshot,
  type CallSyncResponse,
  type GroupEventPayload,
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
    if (
      call.myJoinAttemptId &&
      this.stoppedAttempts.has(call.myJoinAttemptId) &&
      ['ACCEPTED', 'JOINED', 'RECONNECTING'].includes(call.myState ?? '')
    )
      return this.calls.get(call.callId)
    if (call.status === 'COMPLETED')
      this.terminal.set(call.callId, {
        kind: 'GROUP',
        callId: call.callId,
        conversationId: call.conversationId,
      })
    this.calls.set(call.callId, call)
    this.receivedAt.set(call.callId, Date.now())
    this.notify()
    return call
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
) {
  if (!call) return 'loading'
  if (call.status === 'COMPLETED') return 'ended'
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
