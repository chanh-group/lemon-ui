// @vitest-environment happy-dom
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest'
import { GroupCallSession } from './GroupCallSession'
import { GroupCallState } from './groupCallState'
import { groupCallApi } from '../api/group-call.api'
import { callApi } from '../api/call.api'
import { groupSnapshot, syncResult, ids, credentials, deferred } from '../testing/groupFixtures'
import { GROUP_CALL } from '../constants'
import { ApiError } from '@/infrastructure/api/errors'

const { emit, ready } = vi.hoisted(() => ({ emit: vi.fn(), ready: { value: true } }))
vi.mock('@/lib/socket', () => ({
  isChatSocketReady: () => ready.value,
  getChatSocket: () => ({ timeout: () => ({ emit }) }),
}))
vi.mock('../api/group-call.api', () => ({
  groupCallApi: {
    start: vi.fn(),
    join: vi.fn(),
    accept: vi.fn(),
    token: vi.fn(),
    snapshot: vi.fn(),
    sync: vi.fn(),
    leave: vi.fn(),
    end: vi.fn(),
  },
  keepaliveGroupLeave: vi.fn(),
}))
vi.mock('../api/call.api', () => ({ callApi: { listCalls: vi.fn() } }))
const sessions: GroupCallSession[] = []
beforeEach(() => {
  vi.resetAllMocks()
  ready.value = true
  sessionStorage.clear()
  window.history.replaceState({}, '', `/call/${ids.conversation}`)
  vi.mocked(callApi.listCalls).mockResolvedValue({ items: [], hasMore: false })
  vi.mocked(groupCallApi.token).mockResolvedValue(credentials)
  vi.mocked(groupCallApi.snapshot).mockResolvedValue(groupSnapshot())
  vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(groupSnapshot()))
  vi.mocked(groupCallApi.accept).mockResolvedValue({
    call: groupSnapshot({ myState: 'ACCEPTED', myJoinAttemptId: ids.attempt }),
    livekit: credentials,
  })
})
afterEach(() => {
  sessions.splice(0).forEach((session) => session.dispose())
})
function setup(
  intent: 'start' | 'accept' | 'join' | 'resume' = 'accept',
  id: string | undefined = intent === 'start' ? undefined : ids.call,
) {
  const store = new GroupCallState()
  const ports = {
    store,
    invalidate: vi.fn(),
    connect: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn(),
    sync: async () => {
      const result = await groupCallApi.sync([...store.known.keys()])
      store.reconcile(result)
      return result
    },
  }
  if (intent === 'resume')
    sessionStorage.setItem(
      GROUP_CALL.SESSION_KEY,
      JSON.stringify({
        userId: ids.me,
        conversationId: ids.conversation,
        callId: id,
        intent: 'resume',
        joinAttemptId: ids.attempt,
        previousJoinAttemptId: null,
      }),
    )
  const session = new GroupCallSession(ids.me, ids.conversation, intent, id, 'VIDEO', ports)
  session.attach()
  sessions.push(session)
  return { session, ports, store }
}
describe('group session lifecycle and races', () => {
  it('cancels everyone even if a recipient activates the room before the request reaches BE', async () => {
    let call = groupSnapshot({
      callerId: ids.me,
      hostUserId: ids.me,
      myState: 'JOINED',
      myJoinAttemptId: ids.attempt,
    })
    vi.mocked(groupCallApi.snapshot).mockImplementation(async () => call)
    vi.mocked(groupCallApi.end).mockImplementation(async (_id, action) => {
      // The recipient connected after the host's INIT snapshot was rendered.
      call = { ...call, status: 'GROUP_ACTIVE', joinedCount: 2 }
      if (action === 'cancel') throw new ApiError('CALL_INVALID_STATE', 409, 'Already active')
      return { ...call, status: 'COMPLETED', endReason: 'HOST_ENDED' }
    })
    const { session, ports } = setup('resume')
    await session.boot()
    await session.end('cancel')
    expect(groupCallApi.end).toHaveBeenCalledExactlyOnceWith(ids.call, 'end')
    expect(session.terminal).toBe(true)
    expect(session.error).toBeNull()
    expect(ports.disconnect).toHaveBeenCalled()
    session.sdkState('CONNECTED')
    expect(emit).not.toHaveBeenCalled()
  })
  it.each(['end', 'cancel'] as const)(
    'keeps %s pending when an older boot finishes during the end request',
    async (action) => {
      const token = deferred<typeof credentials>()
      const response = deferred<ReturnType<typeof groupSnapshot>>()
      vi.mocked(groupCallApi.snapshot).mockResolvedValue(
        groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt }),
      )
      vi.mocked(groupCallApi.token).mockReturnValue(token.promise)
      vi.mocked(groupCallApi.end).mockReturnValue(response.promise)
      const { session, ports } = setup('resume')
      const boot = session.boot()
      await vi.waitFor(() => expect(groupCallApi.token).toHaveBeenCalled())
      const end = session.end(action)
      token.resolve(credentials)
      await boot
      expect(session.pending).toBe(action)
      expect(ports.connect).not.toHaveBeenCalled()
      expect(session.terminal).toBe(false)
      session.sdkState('CONNECTED')
      expect(emit).not.toHaveBeenCalled()
      response.resolve(groupSnapshot({ status: 'COMPLETED', endReason: 'HOST_ENDED' }))
      await end
      expect(session.terminal).toBe(true)
      expect(session.pending).toBe('none')
    },
  )
  it('ends a late Start result instead of turning Cancel into a personal Leave', async () => {
    const response = deferred<ReturnType<typeof groupSnapshot>>()
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult())
    vi.mocked(groupCallApi.start).mockReturnValue(response.promise)
    vi.mocked(groupCallApi.end).mockResolvedValue(groupSnapshot({ status: 'COMPLETED' }))
    const { session, ports } = setup('start')
    const boot = session.boot()
    await vi.waitFor(() => expect(groupCallApi.start).toHaveBeenCalled())
    await session.end('cancel')
    expect(session.pending).toBe('cancel')
    response.resolve(groupSnapshot({ myState: 'ACCEPTED', myJoinAttemptId: ids.attempt }))
    await boot
    expect(groupCallApi.end).toHaveBeenCalledExactlyOnceWith(ids.call, 'end')
    expect(groupCallApi.leave).not.toHaveBeenCalled()
    expect(groupCallApi.token).not.toHaveBeenCalled()
    expect(ports.connect).not.toHaveBeenCalled()
    expect(session.terminal).toBe(true)
  })
  it('does not create a room after Cancel while the initial sync is still pending', async () => {
    const response = deferred<ReturnType<typeof syncResult>>()
    vi.mocked(groupCallApi.sync).mockReturnValue(response.promise)
    const { session } = setup('start')
    const boot = session.boot()
    await session.end('cancel')
    response.resolve(syncResult())
    await boot
    expect(groupCallApi.start).not.toHaveBeenCalled()
    expect(groupCallApi.end).not.toHaveBeenCalled()
    expect(session.left).toBe(true)
    expect(session.pending).toBe('none')
  })
  it('reconciles a lost end response by callId without waiting for global sync', async () => {
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(
      groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt }),
    )
    const { session } = setup('resume')
    await session.boot()
    vi.mocked(groupCallApi.end).mockRejectedValue(new Error('Timeout after commit'))
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(groupSnapshot({ status: 'COMPLETED' }))
    await session.end('end')
    expect(session.terminal).toBe(true)
    expect(session.error).toBeNull()
    expect(groupCallApi.sync).not.toHaveBeenCalled()
  })
  it('retries an unconfirmed Cancel after reload without resuming media', async () => {
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(
      groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt }),
    )
    const { session, ports } = setup('resume')
    await session.boot()
    vi.mocked(groupCallApi.end).mockRejectedValue(new Error('Network unavailable'))
    await session.end('cancel')
    expect(session.terminal).toBe(false)
    expect(session.error).toBe('CALL_STATE_UNCONFIRMED')
    const saved = sessionStorage.getItem(GROUP_CALL.SESSION_KEY)!
    session.dispose()
    const reloaded = setup('join')
    sessionStorage.setItem(GROUP_CALL.SESSION_KEY, saved)
    vi.mocked(groupCallApi.end).mockResolvedValue(groupSnapshot({ status: 'COMPLETED' }))
    await reloaded.session.boot()
    expect(reloaded.session.terminal).toBe(true)
    expect(reloaded.ports.connect).not.toHaveBeenCalled()
    expect(groupCallApi.accept).not.toHaveBeenCalled()
    expect(groupCallApi.join).not.toHaveBeenCalled()
    expect(ports.connect).toHaveBeenCalledTimes(1)
  })
  it('reconciles a lost Start ID before retrying Cancel, without issuing another Start', async () => {
    const response = deferred<ReturnType<typeof groupSnapshot>>()
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult())
    vi.mocked(groupCallApi.start).mockReturnValue(response.promise)
    const { session, ports } = setup('start')
    const boot = session.boot()
    await vi.waitFor(() => expect(groupCallApi.start).toHaveBeenCalled())
    await session.end('cancel')
    response.reject(new Error('Start response lost'))
    await boot
    expect(session.error).toBe('CALL_STATE_UNCONFIRMED')
    expect(session.pending).toBe('none')
    vi.mocked(groupCallApi.sync).mockResolvedValue(
      syncResult(
        groupSnapshot({
          callerId: ids.me,
          hostUserId: ids.me,
          myState: 'ACCEPTED',
          myJoinAttemptId: ids.attempt,
        }),
      ),
    )
    vi.mocked(groupCallApi.end).mockResolvedValue(groupSnapshot({ status: 'COMPLETED' }))
    await session.retry()
    expect(groupCallApi.start).toHaveBeenCalledTimes(1)
    expect(groupCallApi.end).toHaveBeenCalledExactlyOnceWith(ids.call, 'end')
    expect(session.terminal).toBe(true)
    expect(ports.connect).not.toHaveBeenCalled()
  })
  it('reports host transfer without claiming everyone ended or falling back to Leave', async () => {
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(
      groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt }),
    )
    const { session } = setup('resume')
    await session.boot()
    vi.mocked(groupCallApi.end).mockRejectedValue(new ApiError('FORBIDDEN', 403, 'Host changed'))
    await session.end('end')
    expect(session.error).toBe('CALL_HOST_CHANGED')
    expect(session.terminal).toBe(false)
    expect(groupCallApi.leave).not.toHaveBeenCalled()
  })
  it('treats host Leave during INIT as cancellation even if the recipient is connecting', async () => {
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(
      groupSnapshot({
        callerId: ids.me,
        hostUserId: ids.me,
        myState: 'JOINED',
        myJoinAttemptId: ids.attempt,
      }),
    )
    vi.mocked(groupCallApi.end).mockResolvedValue(groupSnapshot({ status: 'COMPLETED' }))
    const { session } = setup('resume')
    await session.boot()
    await session.leave()
    expect(groupCallApi.end).toHaveBeenCalledExactlyOnceWith(ids.call, 'end')
    expect(groupCallApi.leave).not.toHaveBeenCalled()
    expect(session.terminal).toBe(true)
  })
  it.each(['USER_LEAVE', 'WINDOW_CLOSED'] as const)(
    'keeps %s personal in an active group with other participants',
    async (reason) => {
      const call = groupSnapshot({
        status: 'GROUP_ACTIVE',
        callerId: ids.me,
        hostUserId: ids.me,
        myState: 'JOINED',
        myJoinAttemptId: ids.attempt,
        joinedCount: 3,
      })
      vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
      vi.mocked(groupCallApi.leave).mockResolvedValue({
        ...call,
        myState: 'LEFT',
        hostUserId: ids.other,
        joinedCount: 2,
      })
      const { session } = setup('resume')
      await session.boot()
      await session.leave(reason)
      expect(groupCallApi.leave).toHaveBeenCalledExactlyOnceWith(ids.call, {
        joinAttemptId: ids.attempt,
        reason,
      })
      expect(groupCallApi.end).not.toHaveBeenCalled()
      expect(session.terminal).toBe(false)
      expect(session.left).toBe(true)
    },
  )
  it('does not take a token or connect an existing attempt owned by another document/device', async () => {
    const call = groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(call))
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
    const { session, ports } = setup('join')
    await session.boot()
    expect(session.error).toBe('CONFLICT')
    expect(groupCallApi.token).not.toHaveBeenCalled()
    expect(ports.connect).not.toHaveBeenCalled()
  })
  it('drains the latest SDK state when it changes during two pending ACKs', async () => {
    const call = groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(call))
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
    const callbacks: Array<(error: Error | null, ack: unknown) => void> = []
    emit.mockImplementation((_name, _body, callback) => callbacks.push(callback))
    const { session } = setup('resume')
    await session.boot()
    session.sdkState('CONNECTED')
    session.sdkState('RECONNECTING')
    callbacks[0](null, { ok: true, data: { call } })
    await vi.waitFor(() => expect(emit).toHaveBeenCalledTimes(2))
    session.sdkState('CONNECTED')
    callbacks[1](null, { ok: true, data: { call } })
    await vi.waitFor(() => expect(emit).toHaveBeenCalledTimes(3))
    callbacks[2](null, { ok: true, data: { call } })
    await vi.waitFor(() => expect(session.acknowledgedState).toBe('CONNECTED'))
  })
  it('initiator connects immediately using the server attempt without waiting for accepted', async () => {
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult())
    vi.mocked(groupCallApi.start).mockResolvedValue(
      groupSnapshot({ myState: 'ACCEPTED', myJoinAttemptId: ids.attempt }),
    )
    const { session, ports } = setup('start', undefined)
    await session.boot()
    expect(groupCallApi.start).toHaveBeenCalledTimes(1)
    expect(groupCallApi.token).toHaveBeenCalledWith(ids.call, ids.attempt)
    expect(ports.connect).toHaveBeenCalledWith(credentials.serverUrl, credentials.token, 'VIDEO')
  })
  it('resumes the same joined attempt on F5 without calling Join or Accept', async () => {
    const call = groupSnapshot({ myState: 'RECONNECTING', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(call))
    const { session, ports } = setup('resume')
    await session.boot()
    expect(groupCallApi.accept).not.toHaveBeenCalled()
    expect(groupCallApi.join).not.toHaveBeenCalled()
    expect(groupCallApi.token).toHaveBeenCalledWith(ids.call, ids.attempt)
    expect(ports.connect).toHaveBeenCalledTimes(1)
  })
  it('does not send DISCONNECTED on ready before a room has even connected', async () => {
    const call = groupSnapshot({ myState: 'ACCEPTED', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(call))
    const { session } = setup('resume')
    await session.ready()
    expect(emit).not.toHaveBeenCalled()
  })
  it('rebinds connected media on ready before a slow sync, retaining the same attempt', async () => {
    const joined = groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(joined)
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(joined))
    emit.mockImplementation((_name, _body, callback) =>
      callback(null, { ok: true, data: { call: joined } }),
    )
    const { session, ports, store } = setup('resume')
    await session.boot()
    session.sdkState('CONNECTED')
    await vi.waitFor(() => expect(session.acknowledgedState).toBe('CONNECTED'))
    const connectedCount = ports.connect.mock.calls.length
    ready.value = false
    session.socketDisconnected()
    store.apply({ ...joined, myState: 'RECONNECTING' })
    expect(session.mediaReady).toBe(true)
    expect(ports.disconnect).not.toHaveBeenCalled()
    const sync = deferred<ReturnType<typeof syncResult>>()
    vi.mocked(groupCallApi.sync).mockReturnValue(sync.promise)
    ready.value = true
    const recovery = session.ready()
    expect(emit).toHaveBeenLastCalledWith(
      'call:media-state',
      { callId: ids.call, joinAttemptId: ids.attempt, connectionState: 'CONNECTED' },
      expect.any(Function),
    )
    await vi.waitFor(() => expect(session.call?.myState).toBe('JOINED'))
    expect(session.acknowledgedState).toBe('CONNECTED')
    expect(ports.connect).toHaveBeenCalledTimes(connectedCount)
    expect(groupCallApi.join).not.toHaveBeenCalled()
    expect(groupCallApi.accept).not.toHaveBeenCalled()
    sync.resolve(syncResult(joined))
    await recovery
  })
  it.each(['success', 'timeout'])(
    'ignores a late old-socket ACK %s without stopping media or releasing a new report',
    async (outcome) => {
      const joined = groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt })
      vi.mocked(groupCallApi.snapshot).mockResolvedValue(joined)
      vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(joined))
      const callbacks: Array<(error: Error | null, ack?: unknown) => void> = []
      emit.mockImplementation((_name, _body, callback) => callbacks.push(callback))
      const { session, ports } = setup('resume')
      await session.boot()
      session.sdkState('CONNECTED')
      ready.value = false
      session.socketDisconnected()
      ready.value = true
      const recovery = session.ready()
      expect(callbacks).toHaveLength(2)
      if (outcome === 'timeout') callbacks[0](new Error('old socket closed'))
      else
        callbacks[0](null, {
          ok: true,
          data: { call: { ...joined, myJoinAttemptId: ids.oldAttempt } },
        })
      await Promise.resolve()
      await Promise.resolve()
      expect(session.reporting).toBe(true)
      expect(session.error).toBeNull()
      expect(session.mediaReady).toBe(true)
      expect(ports.disconnect).not.toHaveBeenCalled()
      callbacks[1](null, { ok: true, data: { call: joined } })
      await recovery
      expect(session.acknowledgedState).toBe('CONNECTED')
      expect(session.metadata.joinAttemptId).toBe(ids.attempt)
      expect(callbacks).toHaveLength(2)
    },
  )
  it('ended before Accept response prevents connecting or reviving the call', async () => {
    const response = deferred<Awaited<ReturnType<typeof groupCallApi.accept>>>()
    vi.mocked(groupCallApi.accept).mockReturnValue(response.promise)
    const { session, ports, store } = setup()
    const boot = session.boot()
    await vi.waitFor(() => expect(groupCallApi.accept).toHaveBeenCalled())
    store.end({
      kind: 'GROUP',
      callId: ids.call,
      conversationId: ids.conversation,
      status: 'COMPLETED',
      endReason: 'HOST_ENDED',
    })
    response.resolve({
      call: groupSnapshot({ myState: 'ACCEPTED', myJoinAttemptId: ids.attempt }),
      livekit: credentials,
    })
    await boot
    expect(ports.connect).not.toHaveBeenCalled()
    expect(session.terminal).toBe(true)
  })
  it('Leave during Accept cleans up the committed attempt and never ends everyone', async () => {
    const response = deferred<Awaited<ReturnType<typeof groupCallApi.accept>>>()
    vi.mocked(groupCallApi.accept).mockReturnValue(response.promise)
    vi.mocked(groupCallApi.leave).mockResolvedValue(groupSnapshot({ myState: 'LEFT' }))
    const { session, ports } = setup()
    const boot = session.boot()
    await vi.waitFor(() => expect(groupCallApi.accept).toHaveBeenCalled())
    const requested = vi.mocked(groupCallApi.accept).mock.calls[0][1].joinAttemptId
    await session.leave()
    response.resolve({
      call: groupSnapshot({ myState: 'ACCEPTED', myJoinAttemptId: requested }),
      livekit: credentials,
    })
    await boot
    expect(groupCallApi.leave).toHaveBeenCalledWith(
      ids.call,
      expect.objectContaining({ joinAttemptId: requested }),
    )
    expect(groupCallApi.end).not.toHaveBeenCalled()
    expect(ports.connect).not.toHaveBeenCalled()
  })
  it('ended during token fetch prevents late room connect', async () => {
    const token = deferred<typeof credentials>()
    const call = groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(call))
    vi.mocked(groupCallApi.token).mockReturnValue(token.promise)
    const { session, ports, store } = setup('resume')
    const boot = session.boot()
    await vi.waitFor(() => expect(groupCallApi.token).toHaveBeenCalled())
    store.end({ kind: 'GROUP', callId: ids.call, conversationId: ids.conversation })
    token.resolve(credentials)
    await boot
    expect(ports.connect).not.toHaveBeenCalled()
  })
  it('ended during room.connect disconnects even when the SDK resolves late', async () => {
    const connect = deferred<void>()
    const call = groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(call))
    const { session, ports, store } = setup('resume')
    ports.connect.mockReturnValue(connect.promise)
    const boot = session.boot()
    await vi.waitFor(() => expect(ports.connect).toHaveBeenCalled())
    store.end({ kind: 'GROUP', callId: ids.call, conversationId: ids.conversation })
    connect.resolve()
    await boot
    expect(ports.disconnect).toHaveBeenCalled()
  })
  it('does not let self-left from an old attempt stop the current one', async () => {
    const call = groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(call))
    const { session, ports, store } = setup('resume')
    await session.boot()
    ports.disconnect.mockClear()
    store.stopAttempt(ids.oldAttempt)
    expect(session.left).toBe(false)
    expect(ports.disconnect).not.toHaveBeenCalled()
    store.stopAttempt(ids.attempt)
    expect(session.left).toBe(true)
    expect(ports.disconnect).toHaveBeenCalled()
  })
  it('keeps the same request attempt when a lost response is retried', async () => {
    vi.mocked(groupCallApi.accept).mockRejectedValue(new Error('network'))
    const { session } = setup()
    await session.boot()
    const first = vi.mocked(groupCallApi.accept).mock.calls[0][1]
    await session.retry()
    expect(vi.mocked(groupCallApi.accept).mock.calls[1][1]).toEqual(first)
  })
  it.each([
    ['CALL_USER_BUSY', 409],
    ['CONFLICT', 409],
    ['CONVERSATION_NOT_FOUND', 404],
    ['NOT_PARTICIPANT', 403],
    ['BAD_REQUEST', 400],
    ['UNAUTHORIZED', 401],
    ['INVALID_SESSION', 401],
    ['FORBIDDEN', 403],
    ['VALIDATION_ERROR', 400],
    ['TOO_MANY_REQUESTS', 429],
  ] as const)(
    'permits a new Start on Retry after a confirmed %s rejection',
    async (code, status) => {
      const call = groupSnapshot({
        callerId: ids.me,
        hostUserId: ids.me,
        myState: 'ACCEPTED',
        myJoinAttemptId: ids.attempt,
      })
      vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult())
      vi.mocked(groupCallApi.start)
        .mockRejectedValueOnce(new ApiError(code, status, 'Start rejected before creation'))
        .mockResolvedValueOnce(call)
      const { session, ports } = setup('start')
      await session.boot()
      expect(session.error).toBe(code)
      expect(session.metadata.startRequested).toBe(false)
      expect(JSON.parse(sessionStorage.getItem(GROUP_CALL.SESSION_KEY)!).startRequested).toBe(false)
      expect(groupCallApi.start).toHaveBeenCalledTimes(1)
      expect(ports.connect).not.toHaveBeenCalled()
      await session.retry()
      expect(groupCallApi.start).toHaveBeenCalledTimes(2)
      expect(session.error).toBeNull()
      expect(session.metadata.callId).toBe(ids.call)
      expect(session.metadata.joinAttemptId).toBe(ids.attempt)
      expect(ports.connect).toHaveBeenCalledExactlyOnceWith(
        credentials.serverUrl,
        credentials.token,
        'VIDEO',
      )
    },
  )
  it('persists a rejected Start reset so reloading the popup can start successfully', async () => {
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult())
    vi.mocked(groupCallApi.start)
      .mockRejectedValueOnce(new ApiError('CALL_USER_BUSY', 409, 'Busy'))
      .mockResolvedValueOnce(groupSnapshot({ myState: 'ACCEPTED', myJoinAttemptId: ids.attempt }))
    const first = setup('start')
    await first.session.boot()
    first.session.dispose()
    const reloaded = setup('start')
    await reloaded.session.boot()
    expect(groupCallApi.start).toHaveBeenCalledTimes(2)
    expect(reloaded.session.error).toBeNull()
    expect(reloaded.ports.connect).toHaveBeenCalledTimes(1)
  })
  it.each([
    new ApiError('NETWORK_ERROR', 0, 'Timeout after creation'),
    new ApiError('SERVICE_UNAVAILABLE', 503, 'Response failed after creation'),
  ])(
    'recovers the existing call after an uncertain Start result without creating another call: %s',
    async (error) => {
      const call = groupSnapshot({
        callerId: ids.me,
        hostUserId: ids.me,
        myState: 'ACCEPTED',
        myJoinAttemptId: ids.attempt,
      })
      vi.mocked(groupCallApi.sync)
        .mockResolvedValueOnce(syncResult())
        .mockResolvedValue(syncResult(call))
      vi.mocked(groupCallApi.start).mockRejectedValueOnce(error)
      vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
      const { session, ports } = setup('start')
      await session.boot()
      expect(groupCallApi.start).toHaveBeenCalledTimes(1)
      expect(session.error).toBeNull()
      expect(session.metadata.callId).toBe(ids.call)
      expect(session.metadata.startRequested).toBe(true)
      expect(ports.connect).toHaveBeenCalledTimes(1)
      await session.retry()
      expect(groupCallApi.start).toHaveBeenCalledTimes(1)
      expect(session.error).toBeNull()
      expect(session.metadata.joinAttemptId).toBe(ids.attempt)
    },
  )
  it('does not clear the Start guard for an unrecognized business error', async () => {
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult())
    vi.mocked(groupCallApi.start).mockRejectedValue(
      new ApiError('UNKNOWN_START_ERROR', 409, 'Unknown outcome'),
    )
    const { session } = setup('start')
    await session.boot()
    expect(session.metadata.startRequested).toBe(true)
    await session.retry()
    expect(groupCallApi.start).toHaveBeenCalledTimes(1)
    expect(session.error).toBe('CALL_STATE_UNCONFIRMED')
  })
  it.each([
    new Error('network'),
    new ApiError('NETWORK_ERROR', 0, 'timeout'),
    new ApiError('SERVICE_UNAVAILABLE', 503, 'unavailable'),
  ])('does not blindly issue Start again when its result remains unknown: %s', async (error) => {
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult())
    vi.mocked(groupCallApi.start).mockRejectedValue(error)
    const { session } = setup('start', undefined)
    await session.boot()
    await session.retry()
    expect(groupCallApi.start).toHaveBeenCalledTimes(1)
    expect(session.error).toBe('CALL_STATE_UNCONFIRMED')
    expect(JSON.parse(sessionStorage.getItem(GROUP_CALL.SESSION_KEY)!).startRequested).toBe(true)
  })
  it('only reports current SDK state on a ready socket and stops after Leave', async () => {
    const call = groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(call))
    vi.mocked(groupCallApi.leave).mockResolvedValue(
      groupSnapshot({ myState: 'LEFT', myJoinAttemptId: ids.attempt }),
    )
    emit.mockImplementation((_name, _payload, ack) => ack(null, { ok: true, data: { call } }))
    const { session } = setup('resume')
    await session.boot()
    ready.value = false
    session.sdkState('RECONNECTING')
    session.sdkState('CONNECTED')
    expect(emit).not.toHaveBeenCalled()
    ready.value = true
    await session.ready()
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit.mock.calls[0][1]).toEqual({
      callId: ids.call,
      joinAttemptId: ids.attempt,
      connectionState: 'CONNECTED',
    })
    await session.leave()
    session.sdkState('DISCONNECTED')
    expect(emit).toHaveBeenCalledTimes(1)
  })
  it('unavailable calls stop remaining media even if the SDK stays connected', async () => {
    const call = groupSnapshot({ myState: 'JOINED', myJoinAttemptId: ids.attempt })
    vi.mocked(groupCallApi.snapshot).mockResolvedValue(call)
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(call))
    const { session, store, ports } = setup('resume')
    await session.boot()
    ports.disconnect.mockClear()
    store.remove(ids.call)
    expect(ports.disconnect).toHaveBeenCalled()
    expect(session.terminal).toBe(true)
  })
})
