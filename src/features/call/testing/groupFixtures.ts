import type { GroupCallSnapshot, CallSyncResponse } from '../types/group-call.types'

export const ids = {
  call: '10000000-0000-4000-8000-000000000001',
  conversation: '10000000-0000-4000-8000-000000000002',
  host: '10000000-0000-4000-8000-000000000003',
  me: '10000000-0000-4000-8000-000000000004',
  attempt: '10000000-0000-4000-8000-000000000005',
  oldAttempt: '10000000-0000-4000-8000-000000000006',
  message: '10000000-0000-4000-8000-000000000007',
  other: '10000000-0000-4000-8000-000000000008',
}
export function groupSnapshot(overrides: Partial<GroupCallSnapshot> = {}): GroupCallSnapshot {
  return {
    kind: 'GROUP',
    id: ids.call,
    callId: ids.call,
    conversationId: ids.conversation,
    calleeId: null,
    callerId: ids.host,
    caller: { id: ids.host, username: 'host', fullName: 'Host', avatarUrl: null },
    status: 'GROUP_INIT',
    media: 'VIDEO',
    joinedCount: 1,
    hostUserId: ids.host,
    placeholderMessageId: ids.message,
    startedAt: '2026-12-08T10:00:00.000Z',
    answeredAt: null,
    endedAt: null,
    endReason: null,
    durationSecs: 0,
    serverTime: '2026-12-08T10:00:01.000Z',
    ringExpiresAt: '2026-12-08T10:00:45.000Z',
    myState: 'INVITED',
    myJoinAttemptId: null,
    joinEligibility: 'ALLOWED',
    roster: [
      {
        userId: ids.me,
        username: 'me',
        fullName: 'Me',
        avatarUrl: null,
        state: 'INVITED',
        isHost: false,
        joinAttemptId: null,
        invitedAt: '2026-12-08T10:00:00.000Z',
        acceptedAt: null,
        joinedAt: null,
        leftAt: null,
      },
    ],
    ...overrides,
  }
}
export function syncResult(call?: GroupCallSnapshot): CallSyncResponse {
  return {
    activeCall:
      call && ['ACCEPTED', 'JOINED', 'RECONNECTING'].includes(call.myState ?? '') ? call : null,
    calls: call ? [call] : [],
    invitations: call?.myState === 'INVITED' ? [call] : [],
    unavailableCallIds: [],
    serverTime: '2026-12-08T10:00:01.000Z',
  }
}
export const credentials = {
  serverUrl: 'wss://media.example.test',
  room: 'room',
  token: 'private-token',
}
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
