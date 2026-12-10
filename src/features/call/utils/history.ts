import { CALL_STATUS } from '@/features/call/constants'
import type { CallEntry, CallResponse } from '../types/call.types'
import { isGroupCall, type GroupCallSnapshot } from '../types/group-call.types'

export function callOutcome(
  call: Pick<CallResponse, 'callerId' | 'status' | 'answeredAt' | 'endedAt'> | GroupCallSnapshot,
  viewerId: string,
): CallEntry['outcome'] {
  if (isGroupCall(call)) {
    const mine = call.roster.find((member) => member.userId === viewerId)
    if (mine?.joinedAt) return call.status === 'COMPLETED' ? 'answered' : 'ongoing'
    if (call.myState === 'DECLINED') return 'rejected'
    if (call.endReason === 'SYSTEM_FAILURE') return 'failed'
    if (call.status !== 'COMPLETED') return call.myState === 'MISSED' ? 'missed' : 'ongoing'
    return call.callerId === viewerId && call.endReason === 'CANCELLED_BEFORE_ACTIVE'
      ? 'cancelled'
      : 'missed'
  }
  if (call.answeredAt) return call.endedAt ? 'answered' : 'ongoing'
  if (call.status === CALL_STATUS.MISSED) return 'missed'
  if (call.status === CALL_STATUS.REJECTED) return 'rejected'
  if (call.status === CALL_STATUS.FAILED) return 'failed'
  if (call.status === CALL_STATUS.CANCELLED || call.status === CALL_STATUS.COMPLETED)
    return call.callerId === viewerId ? 'cancelled' : 'missed'
  return 'ongoing'
}

export function callOutcomeLabelKey(
  outcome: CallEntry['outcome'],
  direction: CallEntry['direction'],
): string {
  if (outcome === 'missed' && direction === 'outgoing') return 'chat.callNoAnswerHistory'
  const keys: Record<CallEntry['outcome'], string> = {
    answered: 'chat.callAnsweredHistory',
    missed: 'chat.missedCall',
    cancelled: 'chat.callCancelledHistory',
    rejected: 'chat.callRejectedHistory',
    failed: 'chat.callFailedHistory',
    ongoing: 'chat.callOngoingHistory',
  }
  return keys[outcome]
}

export function localCallDay(startedAt: string): string {
  const date = new Date(startedAt)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function groupCallsByDay(calls: CallEntry[]): Array<{ day: string; calls: CallEntry[] }> {
  const groups = new Map<string, CallEntry[]>()
  for (const call of calls) {
    const day = localCallDay(call.startedAt)
    const list = groups.get(day) ?? []
    list.push(call)
    groups.set(day, list)
  }
  return [...groups].map(([day, items]) => ({ day, calls: items }))
}

export interface CallPeerDayGroup {
  key: string
  day: string
  peerId: string
  name: string
  avatarUrl?: string | null
  calls: CallEntry[]
}

/** Keep API recency order while collecting each peer's calls within a local day. */
export function groupCallsByPeerDay(calls: CallEntry[]): CallPeerDayGroup[] {
  const groups = new Map<string, CallPeerDayGroup>()
  for (const call of calls) {
    const day = localCallDay(call.startedAt)
    const key = `${day}:${call.callKind === 'GROUP' ? 'GROUP:' : ''}${call.peerId || call.conversationId}`
    const group = groups.get(key)
    if (group) group.calls.push(call)
    else
      groups.set(key, {
        key,
        day,
        peerId: call.peerId,
        name: call.name,
        avatarUrl: call.avatarUrl,
        calls: [call],
      })
  }
  return [...groups.values()]
}
