// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/infrastructure/api/client'
import { REALTIME_EVENTS, SOCKET_LIFECYCLE_EVENTS } from '@/domain/realtime/constants'
import { GroupCallProvider } from '../context/GroupCallContext'
import { useGroupCallSession } from './useGroupCallSession'
import { credentials, deferred, groupSnapshot, ids, syncResult } from '../testing/groupFixtures'
import { GROUP_CALL } from '../constants'
import { keepaliveGroupLeave } from '../api/group-call.api'
import type { CallSyncResponse, GroupCallSnapshot } from '../types/group-call.types'

const socket = vi.hoisted(() => ({
  listeners: new Map<string, Set<(data: unknown) => void>>(),
  emit: vi.fn(),
  ready: true,
}))
const sdk = vi.hoisted(() => ({
  rooms: [] as any[],
  connect: vi.fn(),
  disconnect: vi.fn(),
  audio: vi.fn(),
  video: vi.fn(),
}))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: '10000000-0000-4000-8000-000000000004' },
  }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/infrastructure/api/client', () => ({
  API_BASE_URL: '/api',
  api: { get: vi.fn(), post: vi.fn() },
}))
vi.mock('../utils/callSounds', () => ({ playIncomingRingtone: () => vi.fn() }))
vi.mock('../api/group-call.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/group-call.api')>()),
  keepaliveGroupLeave: vi.fn(),
}))
vi.mock('@/lib/socket', () => ({
  isChatSocketReady: () => socket.ready,
  getChatSocket: () => ({
    on: (name: string, callback: (data: unknown) => void) => {
      if (!socket.listeners.has(name)) socket.listeners.set(name, new Set())
      socket.listeners.get(name)!.add(callback)
    },
    off: (name: string, callback: (data: unknown) => void) =>
      socket.listeners.get(name)?.delete(callback),
    timeout: () => ({ emit: socket.emit }),
  }),
}))
vi.mock('livekit-client', () => {
  class Room {
    state = 'disconnected'
    canPlaybackAudio = true
    remoteParticipants = new Map()
    listeners = new Map<string, Set<(state: string) => void>>()
    localParticipant = {
      identity: 'local',
      isLocal: true,
      isSpeaking: false,
      isMicrophoneEnabled: false,
      isCameraEnabled: false,
      trackPublications: new Map(),
      publishTrack: vi.fn(),
      getTrackPublication: vi.fn(),
    }
    constructor() {
      sdk.rooms.push(this)
    }
    on(name: string, callback: (state: string) => void) {
      if (!this.listeners.has(name)) this.listeners.set(name, new Set())
      this.listeners.get(name)!.add(callback)
      return this
    }
    off(name: string, callback: (state: string) => void) {
      this.listeners.get(name)?.delete(callback)
      return this
    }
    async connect(...args: unknown[]) {
      await sdk.connect(...args)
      this.state = 'connected'
      this.listeners.get('state')?.forEach((callback) => callback('connected'))
    }
    disconnect = sdk.disconnect
  }
  return {
    Room,
    createLocalAudioTrack: sdk.audio,
    createLocalVideoTrack: sdk.video,
    ConnectionState: {
      Connected: 'connected',
      Disconnected: 'disconnected',
      Reconnecting: 'reconnecting',
      SignalReconnecting: 'signalReconnecting',
    },
    Track: {
      Kind: { Audio: 'audio', Video: 'video' },
      Source: { Microphone: 'microphone', Camera: 'camera' },
    },
    RoomEvent: {
      TrackSubscribed: 'sub',
      TrackUnsubscribed: 'unsub',
      ParticipantConnected: 'join',
      ParticipantDisconnected: 'left',
      TrackMuted: 'muted',
      TrackUnmuted: 'unmuted',
      LocalTrackPublished: 'localPub',
      LocalTrackUnpublished: 'localUnpub',
      ActiveSpeakersChanged: 'speakers',
      TrackPublished: 'pub',
      TrackUnpublished: 'unpub',
      ConnectionStateChanged: 'state',
      AudioPlaybackStatusChanged: 'audio',
    },
  }
})
beforeEach(() => {
  vi.resetAllMocks()
  sessionStorage.clear()
  socket.listeners.clear()
  socket.ready = true
  sdk.rooms.length = 0
  window.history.replaceState({}, '', `/call/${ids.conversation}?callId=${ids.call}&intent=accept`)
  sdk.connect.mockResolvedValue(undefined)
  sdk.audio.mockRejectedValue(new Error('No microphone'))
  sdk.video.mockRejectedValue(new Error('No camera'))
})
afterEach(async () => {
  cleanup()
  // Route-exit cleanup is deferred past StrictMode's mount probe. Finish it before
  // resetting transport mocks for the next test.
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
  else await new Promise((resolve) => setTimeout(resolve, 0))
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
function setup(firstSync?: Promise<CallSyncResponse>, initialConversationId = ids.conversation) {
  let call = groupSnapshot()
  let syncReads = 0
  vi.mocked(api.get).mockImplementation(async (url) => {
    if (url === '/calls/sync') {
      syncReads++
      return { data: firstSync && syncReads === 1 ? await firstSync : syncResult(call) }
    }
    if (url === `/calls/${ids.call}`) return { data: call }
    if (url === `/calls/${ids.call}/token`) return { data: credentials }
    throw new Error(`Unexpected GET ${url}`)
  })
  vi.mocked(api.post).mockImplementation(async (url, body) => {
    if (url !== `/calls/${ids.call}/accept`) throw new Error(`Unexpected POST ${url}`)
    const attempt = (body as { joinAttemptId: string }).joinAttemptId
    call = {
      ...call,
      myState: 'ACCEPTED',
      myJoinAttemptId: attempt,
      roster: call.roster.map((member) =>
        member.userId === ids.me
          ? { ...member, state: 'ACCEPTED', joinAttemptId: attempt }
          : member,
      ),
    }
    return { data: { ...call, livekit: credentials } }
  })
  socket.emit.mockImplementation((_name, body: { joinAttemptId: string }, ack) => {
    call = { ...call, myState: 'JOINED', myJoinAttemptId: body.joinAttemptId }
    ack(null, { ok: true, data: { call } })
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <GroupCallProvider>{children}</GroupCallProvider>
    </QueryClientProvider>
  )
  const hook = renderHook(
    ({ conversationId }) =>
      useGroupCallSession(ids.me, conversationId, 'accept', ids.call, 'VOICE'),
    { initialProps: { conversationId: initialConversationId }, wrapper, reactStrictMode: true },
  )
  return {
    ...hook,
    setCall: (next: GroupCallSnapshot) => {
      call = next
    },
  }
}
describe('group recipient accept through real provider, sync, session and media hooks', () => {
  it('retains the media room across socket renewal and reports the same CONNECTED attempt on ready', async () => {
    const { result, setCall } = setup()
    await waitFor(() => expect(result.current.session.acknowledgedState).toBe('CONNECTED'))
    const attempt = result.current.session.metadata.joinAttemptId
    const room = sdk.rooms[0]
    sdk.disconnect.mockClear()
    socket.emit.mockClear()
    act(() => {
      socket.ready = false
      socket.listeners
        .get(SOCKET_LIFECYCLE_EVENTS.DISCONNECT)
        ?.forEach((callback) => callback('io client disconnect'))
      setCall({ ...result.current.call!, myState: 'RECONNECTING', status: 'GROUP_ACTIVE' })
    })
    expect(result.current.socketReady).toBe(false)
    expect(result.current.session.mediaReady).toBe(true)
    expect(result.current.session.left).toBe(false)
    expect(sdk.disconnect).not.toHaveBeenCalled()
    expect(socket.emit).not.toHaveBeenCalled()
    act(() => {
      socket.ready = true
      socket.listeners
        .get(REALTIME_EVENTS.READY)
        ?.forEach((callback) => callback({ userId: ids.me }))
    })
    await waitFor(() => expect(result.current.session.acknowledgedState).toBe('CONNECTED'))
    expect(socket.emit).toHaveBeenCalledWith(
      'call:media-state',
      { callId: ids.call, joinAttemptId: attempt, connectionState: 'CONNECTED' },
      expect.any(Function),
    )
    expect(sdk.rooms).toEqual([room])
    expect(sdk.connect).toHaveBeenCalledTimes(1)
    expect(sdk.disconnect).not.toHaveBeenCalled()
    expect(result.current.session.metadata.joinAttemptId).toBe(attempt)
    expect(api.post).toHaveBeenCalledTimes(1)
    expect(keepaliveGroupLeave).not.toHaveBeenCalled()
  })
  it.each([{ key: 'F5' }, { key: 'r', ctrlKey: true }, { key: 'R', metaKey: true }])(
    'keeps the same popup participation on keyboard reload $key',
    async (keys) => {
      vi.useFakeTimers()
      const { result, unmount } = setup()
      await act(() => vi.advanceTimersByTimeAsync(0))
      const attempt = result.current.session.metadata.joinAttemptId
      window.dispatchEvent(new KeyboardEvent('keydown', keys))
      window.dispatchEvent(new Event('beforeunload'))
      window.dispatchEvent(new Event('pagehide'))
      unmount()
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(keepaliveGroupLeave).not.toHaveBeenCalled()
      expect(api.post).not.toHaveBeenCalledWith(
        `/calls/${ids.call}/leave`,
        expect.anything(),
        expect.anything(),
      )
      expect(result.current.session.metadata.joinAttemptId).toBe(attempt)
      expect(result.current.session.metadata.leaveRequested).toBeFalsy()
    },
  )
  it.each([false, true])(
    'sends one keepalive Leave from the popup when it unloads (parent closed: %s)',
    async (closed) => {
      vi.useFakeTimers()
      const parent = { closed: false, postMessage: vi.fn() }
      vi.stubGlobal('opener', parent)
      const { result } = setup()
      await act(() => vi.advanceTimersByTimeAsync(0))
      parent.closed = closed
      window.dispatchEvent(new Event('beforeunload'))
      window.dispatchEvent(new Event('pagehide'))
      expect(keepaliveGroupLeave).toHaveBeenCalledExactlyOnceWith(
        ids.call,
        result.current.session.metadata.joinAttemptId,
      )
    },
  )
  it('does not send another popup Leave once the call has ended', async () => {
    vi.useFakeTimers()
    const { result } = setup()
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() =>
      result.current.session.ports.store.end({
        kind: 'GROUP',
        callId: ids.call,
        conversationId: ids.conversation,
      }),
    )
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('pagehide'))
    expect(keepaliveGroupLeave).not.toHaveBeenCalled()
  })
  it('periodically announces the current attempt so a reloaded parent can reattach', async () => {
    vi.useFakeTimers()
    const parent = { closed: false, postMessage: vi.fn() }
    vi.stubGlobal('opener', parent)
    const { result } = setup()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.session.metadata.joinAttemptId).toBeTruthy()
    parent.postMessage.mockClear()
    await act(() => vi.advanceTimersByTimeAsync(GROUP_CALL.WINDOW_CHECK_MS))
    expect(parent.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'LEMON_GROUP_SESSION',
        callId: ids.call,
        joinAttemptId: result.current.session.metadata.joinAttemptId,
      }),
      window.location.origin,
    )
    expect(result.current.session.metadata.leaveRequested).toBeFalsy()
    expect(api.post).not.toHaveBeenCalledWith(
      `/calls/${ids.call}/leave`,
      expect.anything(),
      expect.anything(),
    )
  })
  it('leaves the exact attempt when the parent actually closes', async () => {
    vi.useFakeTimers()
    const parent = { closed: false, postMessage: vi.fn() }
    vi.stubGlobal('opener', parent)
    const { result } = setup()
    await act(() => vi.advanceTimersByTimeAsync(0))
    const attempt = result.current.session.metadata.joinAttemptId
    vi.mocked(api.post).mockResolvedValue({
      data: {
        ...result.current.call!,
        myState: 'LEFT',
        roster: result.current.call!.roster.map((member) => ({ ...member, state: 'LEFT' })),
      },
    })
    parent.closed = true
    await act(() => vi.advanceTimersByTimeAsync(GROUP_CALL.WINDOW_CHECK_MS))
    expect(api.post).toHaveBeenCalledWith(
      `/calls/${ids.call}/leave`,
      {
        joinAttemptId: attempt,
        reason: 'WINDOW_CLOSED',
      },
      expect.anything(),
    )
    expect(result.current.session.left).toBe(true)
    expect(sdk.disconnect).toHaveBeenCalled()
  })
  it('opens both media directions when LiveKit connects without waiting for a delayed ACK', async () => {
    const connected = deferred<void>()
    sdk.connect.mockReturnValue(connected.promise)
    const { result } = setup()
    let respond!: (error: Error | null, data: unknown) => void
    socket.emit.mockImplementation((_name, _body, callback) => {
      respond = callback
    })
    await waitFor(() => expect(sdk.connect).toHaveBeenCalledTimes(1))
    expect(result.current.call?.myState).toBe('ACCEPTED')
    expect(result.current.session.mediaReady).toBe(false)
    expect(sdk.audio).not.toHaveBeenCalled()
    expect(sdk.video).not.toHaveBeenCalled()
    const publication = { setSubscribed: vi.fn() }
    act(() => {
      sdk.rooms[0].remoteParticipants.set('host', {
        trackPublications: new Map([['audio', publication]]),
      })
    })
    await act(async () => {
      connected.resolve()
      await connected.promise
    })
    await waitFor(() => expect(sdk.audio).toHaveBeenCalledTimes(1))
    expect(result.current.call?.myState).toBe('ACCEPTED')
    expect(result.current.session.mediaReady).toBe(true)
    expect(result.current.session.acknowledgedState).toBeNull()
    expect(publication.setSubscribed).toHaveBeenCalledWith(true)
    const joined = {
      ...result.current.call!,
      myState: 'JOINED' as const,
      status: 'GROUP_ACTIVE' as const,
    }
    await act(async () => respond(null, { ok: true, data: { call: joined } }))
    await waitFor(() => expect(sdk.audio).toHaveBeenCalledTimes(1))
    expect(result.current.session.mediaReady).toBe(true)
    expect(publication.setSubscribed).toHaveBeenCalledWith(true)
    expect(sdk.video).toHaveBeenCalledTimes(1)
  })
  it('applies a matching participant-joined event directly while the ACK is still pending', async () => {
    const { result, setCall } = setup()
    socket.emit.mockImplementation(() => undefined)
    await waitFor(() => expect(socket.emit).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(sdk.audio).toHaveBeenCalledTimes(1))
    act(() => {
      setCall({ ...result.current.call!, myState: 'JOINED', status: 'GROUP_ACTIVE' })
      socket.listeners.get(REALTIME_EVENTS.CALL_PARTICIPANT_JOINED)?.forEach((callback) =>
        callback({
          kind: 'GROUP',
          callId: ids.call,
          conversationId: ids.conversation,
          userId: ids.me,
          joinAttemptId: result.current.session.metadata.joinAttemptId,
          joinedCount: 2,
          joinedAt: '2026-12-08T10:00:10.000Z',
        }),
      )
    })
    await waitFor(() => expect(sdk.audio).toHaveBeenCalledTimes(1))
    expect(result.current.call?.myState).toBe('JOINED')
    expect(result.current.session.acknowledgedState).toBeNull()
  })
  it('stops media if a background ACK carries a different attempt', async () => {
    const { result } = setup()
    socket.emit.mockImplementation((_name, _body, callback) => {
      callback(null, {
        ok: true,
        data: {
          call: groupSnapshot({
            myState: 'JOINED',
            myJoinAttemptId: ids.oldAttempt,
          }),
        },
      })
    })
    await waitFor(() => expect(socket.emit).toHaveBeenCalledTimes(1))
    expect(result.current.session.mediaReady).toBe(false)
    expect(result.current.session.error).toBe('CONFLICT')
    expect(sdk.disconnect).toHaveBeenCalled()
    expect(sdk.audio).not.toHaveBeenCalled()
  })
  it('stops already enabled media if background retries cannot confirm the attempt', async () => {
    const { result } = setup()
    const callbacks: Array<(error: Error) => void> = []
    socket.emit.mockImplementation((_name, _body, callback) => callbacks.push(callback))
    await waitFor(() => expect(sdk.audio).toHaveBeenCalledTimes(1))
    expect(result.current.session.mediaReady).toBe(true)
    await act(async () => callbacks[0](new Error('timeout')))
    await waitFor(() => expect(callbacks).toHaveLength(2))
    await act(async () => callbacks[1](new Error('timeout')))
    await waitFor(() => expect(result.current.session.error).toBe('CALL_STATE_UNCONFIRMED'))
    expect(result.current.session.mediaReady).toBe(false)
    expect(sdk.audio).toHaveBeenCalledTimes(1)
    expect(sdk.disconnect).toHaveBeenCalled()
  })
  it('keeps media enabled after an ACK timeout if reconciliation confirms the same JOINED attempt', async () => {
    const { result, setCall } = setup()
    let respond!: (error: Error) => void
    socket.emit.mockImplementation((_name, _body, callback) => {
      respond = callback
    })
    await waitFor(() => expect(sdk.audio).toHaveBeenCalledTimes(1))
    setCall({ ...result.current.call!, myState: 'JOINED', status: 'GROUP_ACTIVE' })
    await act(async () => respond(new Error('timeout')))
    await waitFor(() => expect(result.current.session.acknowledgedState).toBe('CONNECTED'))
    expect(result.current.session.mediaReady).toBe(true)
    expect(result.current.session.error).toBeNull()
    expect(socket.emit).toHaveBeenCalledTimes(1)
  })
  it('disconnects immediately when BE rejects the background media report', async () => {
    const { result } = setup()
    let respond!: (error: Error | null, data: unknown) => void
    socket.emit.mockImplementation((_name, _body, callback) => {
      respond = callback
    })
    await waitFor(() => expect(sdk.audio).toHaveBeenCalledTimes(1))
    await act(async () =>
      respond(null, {
        ok: false,
        error: { code: 'CALL_INVALID_STATE', message: 'Attempt has expired' },
      }),
    )
    expect(result.current.session.error).toBe('CALL_INVALID_STATE')
    expect(result.current.session.mediaReady).toBe(false)
    expect(sdk.disconnect).toHaveBeenCalled()
  })
  it('stops on self-left while ACK is pending and ignores the late successful ACK', async () => {
    const { result } = setup()
    let respond!: (error: Error | null, data: unknown) => void
    socket.emit.mockImplementation((_name, _body, callback) => {
      respond = callback
    })
    await waitFor(() => expect(sdk.audio).toHaveBeenCalledTimes(1))
    const joined = { ...result.current.call!, myState: 'JOINED', status: 'GROUP_ACTIVE' }
    act(() =>
      socket.listeners.get(REALTIME_EVENTS.CALL_PARTICIPANT_LEFT)?.forEach((callback) =>
        callback({
          kind: 'GROUP',
          callId: ids.call,
          conversationId: ids.conversation,
          userId: ids.me,
          joinAttemptId: result.current.session.metadata.joinAttemptId,
          joinedCount: 2,
        }),
      ),
    )
    expect(result.current.session.left).toBe(true)
    expect(result.current.session.mediaReady).toBe(false)
    await act(async () => respond(null, { ok: true, data: { call: joined } }))
    expect(result.current.call?.myState).toBe('LEFT')
    expect(sdk.audio).toHaveBeenCalledTimes(1)
    expect(sdk.disconnect).toHaveBeenCalled()
  })
  it('stops the recipient when the host ends during connection, even if LiveKit resolves later', async () => {
    const connected = deferred<void>()
    sdk.connect.mockReturnValue(connected.promise)
    const { result, setCall } = setup()
    await waitFor(() => expect(sdk.connect).toHaveBeenCalledTimes(1))
    expect(result.current.call?.myState).toBe('ACCEPTED')
    act(() => {
      setCall(groupSnapshot({ status: 'COMPLETED', endReason: 'CANCELLED_BEFORE_ACTIVE' }))
      socket.listeners.get(REALTIME_EVENTS.CALL_ENDED)?.forEach((callback) =>
        callback({
          kind: 'GROUP',
          callId: ids.call,
          conversationId: ids.conversation,
          status: 'COMPLETED',
          endReason: 'CANCELLED_BEFORE_ACTIVE',
        }),
      )
    })
    expect(result.current.session.terminal).toBe(true)
    await act(async () => {
      connected.resolve()
      await connected.promise
    })
    expect(result.current.call?.status).toBe('COMPLETED')
    expect(sdk.disconnect).toHaveBeenCalled()
    expect(socket.emit).not.toHaveBeenCalled()
    expect(sdk.audio).not.toHaveBeenCalled()
    expect(sdk.video).not.toHaveBeenCalled()
  })
  it('ignores an older CONNECTED ACK after the host has ended the call', async () => {
    const connected = deferred<void>()
    sdk.connect.mockReturnValue(connected.promise)
    const { result, setCall } = setup()
    let respond!: (error: Error | null, data: unknown) => void
    socket.emit.mockImplementation((_name, _body, callback) => {
      respond = callback
    })
    await waitFor(() => expect(sdk.connect).toHaveBeenCalledTimes(1))
    await act(async () => {
      connected.resolve()
      await connected.promise
    })
    await waitFor(() => expect(socket.emit).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(sdk.audio).toHaveBeenCalledTimes(1))
    const oldCall = {
      ...result.current.call!,
      status: 'GROUP_ACTIVE' as const,
      myState: 'JOINED' as const,
    }
    act(() => {
      setCall(groupSnapshot({ status: 'COMPLETED', endReason: 'HOST_ENDED' }))
      socket.listeners.get(REALTIME_EVENTS.CALL_ENDED)?.forEach((callback) =>
        callback({
          kind: 'GROUP',
          callId: ids.call,
          conversationId: ids.conversation,
          status: 'COMPLETED',
          endReason: 'HOST_ENDED',
        }),
      )
    })
    await act(async () => respond(null, { ok: true, data: { call: oldCall } }))
    expect(result.current.session.terminal).toBe(true)
    expect(result.current.call?.status).toBe('COMPLETED')
    expect(result.current.session.error).toBeNull()
    expect(sdk.disconnect).toHaveBeenCalled()
    expect(socket.emit).toHaveBeenCalledTimes(1)
    expect(sdk.audio).toHaveBeenCalledTimes(1)
  })
  it('keeps a confirmed join when a concurrent ready sync fails after the media ACK', async () => {
    const response = deferred<CallSyncResponse>()
    const connected = deferred<void>()
    sdk.connect.mockReturnValue(connected.promise)
    const { result } = setup(response.promise)
    await waitFor(() => expect(sdk.connect).toHaveBeenCalledTimes(1))
    act(() => socket.listeners.get('ready')?.forEach((callback) => callback({ userId: ids.me })))
    await act(async () => {
      connected.resolve()
      await connected.promise
    })
    await waitFor(() => expect(result.current.call?.myState).toBe('JOINED'))
    await act(async () => {
      response.reject(new Error('Sync unavailable'))
      await response.promise.catch(() => undefined)
    })
    expect(result.current.session.error).toBeNull()
  })
  it('does not block accepting a known invitation behind a slow global sync', async () => {
    const response = deferred<CallSyncResponse>()
    const { result } = setup(response.promise)
    act(() => socket.listeners.get('ready')?.forEach((callback) => callback({ userId: ids.me })))
    try {
      await waitFor(() => expect(sdk.connect).toHaveBeenCalledTimes(1))
      expect(result.current.session.error).toBeNull()
    } finally {
      await act(async () => {
        response.resolve(syncResult(groupSnapshot()))
        await response.promise
      })
    }
    await waitFor(() => expect(result.current.call?.myState).toBe('JOINED'))
    expect(result.current.session.error).toBeNull()
  })
  it('leaves the previous session when its identity changes', async () => {
    vi.useFakeTimers()
    const { result, rerender } = setup()
    await act(() => vi.advanceTimersByTimeAsync(0))
    const previousSession = result.current.session
    const attempt = previousSession.metadata.joinAttemptId
    vi.mocked(api.post).mockResolvedValue({
      data: { ...result.current.call!, myState: 'LEFT', myJoinAttemptId: attempt },
    })

    rerender({ conversationId: ids.other })
    expect(result.current.session).not.toBe(previousSession)
    expect(result.current.session.conversationId).toBe(ids.other)
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(JSON.parse(sessionStorage.getItem(GROUP_CALL.SESSION_KEY)!).conversationId).toBe(
      ids.other,
    )
    expect(api.post).toHaveBeenCalledWith(
      `/calls/${ids.call}/leave`,
      { joinAttemptId: attempt, reason: 'USER_LEAVE' },
      expect.anything(),
    )
  })
  it('leaves an active attempt when the hook is truly unmounted', async () => {
    vi.useFakeTimers()
    const { result, unmount } = setup()
    await act(() => vi.advanceTimersByTimeAsync(0))
    const attempt = result.current.session.metadata.joinAttemptId
    vi.mocked(api.post).mockResolvedValue({ data: groupSnapshot({ myState: 'LEFT' }) })

    unmount()
    await act(() => vi.advanceTimersByTimeAsync(0))

    expect(api.post).toHaveBeenCalledWith(
      `/calls/${ids.call}/leave`,
      { joinAttemptId: attempt, reason: 'USER_LEAVE' },
      expect.anything(),
    )
  })
  it('accepts an invitation and connects once under root StrictMode', async () => {
    const { result } = setup()
    await waitFor(() => expect(result.current.call?.myState).toBe('JOINED'))
    expect(result.current.session.error).toBeNull()
    expect(api.post).toHaveBeenCalledWith(
      `/calls/${ids.call}/accept`,
      expect.objectContaining({ joinAttemptId: expect.any(String), previousJoinAttemptId: null }),
      expect.anything(),
    )
    expect(sdk.connect).toHaveBeenCalledTimes(1)
    expect(api.post).not.toHaveBeenCalledWith(
      `/calls/${ids.call}/leave`,
      expect.anything(),
      expect.anything(),
    )
  })
})
