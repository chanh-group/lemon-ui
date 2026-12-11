// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REALTIME_EVENTS, SOCKET_LIFECYCLE_EVENTS } from '@/domain/realtime/constants'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { friendRelationshipFixture } from '@/features/friend/testing/relationshipFixtures'
import { callApi, sendBeaconCallTermination } from '../../api/call.api'
import { DIRECT_CALL_RECOVERY_RETRY_MS } from '../../constants'
import type { CallResponse, CallStatus, LiveKitConnectionDetails } from '../../types/call.types'
import { DirectCallScreen } from './DirectCallScreen'

const state = vi.hoisted(() => ({
  ready: true,
  listeners: new Map<string, Set<(payload: unknown) => void>>(),
  emit: vi.fn(),
  translate: (key: string) => key,
  livekit: {
    connect: vi.fn(),
    disconnect: vi.fn(),
    requestMediaPermissions: vi.fn(),
    toggleMicrophone: vi.fn(),
    toggleCamera: vi.fn(),
    flipCamera: vi.fn(),
    remoteAudioTrack: { sid: 'audio-before-renewal' },
    remoteVideoTrack: { sid: 'video-before-renewal' },
    isReconnecting: false,
    isMuted: false,
    isCameraOff: false,
  },
}))
vi.mock('@/features/auth/api', () => ({ useAuth: () => ({ user: { id: 'me', username: 'me' } }) }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: state.translate }),
}))
vi.mock('@/features/conversation/hooks/useConversations', () => ({
  useConversationQuery: () => ({ data: { name: 'Peer', isGroup: false }, isPending: false }),
}))
vi.mock('@/lib/socket', () => ({
  isChatSocketReady: () => state.ready,
  getChatSocket: () => ({
    on: (event: string, listener: (payload: unknown) => void) => {
      if (!state.listeners.has(event)) state.listeners.set(event, new Set())
      state.listeners.get(event)!.add(listener)
    },
    off: (event: string, listener: (payload: unknown) => void) =>
      state.listeners.get(event)?.delete(listener),
    emit: state.emit,
  }),
}))
vi.mock('../../api/call.api', () => ({
  callApi: {
    getActiveCall: vi.fn(),
    getCallToken: vi.fn(),
    getCallById: vi.fn(),
    initiateCall: vi.fn(),
    acceptCall: vi.fn(),
    endCall: vi.fn(),
    cancelCall: vi.fn(),
    rejectCall: vi.fn(),
  },
  isBenignCallStateError: () => false,
  sendBeaconCallTermination: vi.fn(),
}))
vi.mock('../../hooks/useLiveKitCall', () => ({ useLiveKitCall: () => state.livekit }))
vi.mock('../../utils/callSounds', () => ({
  playConnectedTone: vi.fn(),
  playHangupTone: vi.fn(),
  playOutgoingDialingSound: () => vi.fn(),
}))
vi.mock('./VoiceCallStage', () => ({
  VoiceCallStage: ({
    phase,
    seconds,
    remoteAudioTrack,
  }: {
    phase: string
    seconds: number
    remoteAudioTrack: { sid: string }
  }) => (
    <output
      data-testid="stage"
      data-phase={phase}
      data-seconds={seconds}
      data-track={remoteAudioTrack?.sid}
    />
  ),
}))
vi.mock('./VideoCallStage', () => ({
  VideoCallStage: ({
    seconds,
    remoteVideoTrack,
  }: {
    seconds: number
    remoteVideoTrack: { sid: string }
  }) => (
    <output
      data-testid="stage"
      data-phase="active"
      data-seconds={seconds}
      data-track={remoteVideoTrack?.sid}
    />
  ),
}))
vi.mock('./CallControls', () => ({
  CallControls: ({ onEnd }: { onEnd: () => void }) => <button onClick={onEnd}>Hang up</button>,
}))

const credentials: LiveKitConnectionDetails = {
  serverUrl: 'wss://media.example.test',
  room: 'direct-room',
  token: 'media-token',
}
function call(overrides: Partial<CallResponse> = {}): CallResponse {
  return {
    id: 'direct-call',
    conversationId: 'conversation',
    callerId: 'me',
    calleeId: 'peer',
    media: 'VOICE',
    status: 'ACCEPTED',
    startedAt: new Date(Date.now() - 120_000).toISOString(),
    answeredAt: new Date(Date.now() - 60_000).toISOString(),
    endedAt: null,
    durationSecs: 0,
    relationship: friendRelationshipFixture,
    ...overrides,
  }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
async function settle() {
  await act(() => vi.advanceTimersByTimeAsync(0))
}
function emit(event: string, payload?: unknown) {
  state.listeners.get(event)?.forEach((listener) => listener(payload))
}
function disconnect() {
  act(() => {
    state.ready = false
    emit(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, 'io client disconnect')
  })
}
async function ready() {
  act(() => {
    state.ready = true
    emit(REALTIME_EVENTS.READY, { userId: 'me' })
  })
  await settle()
}
async function open(phase = 'active', media = 'voice') {
  const view = render(
    <MemoryRouter
      initialEntries={[`/call/conversation?callId=direct-call&state=${phase}&media=${media}`]}
    >
      <Routes>
        <Route path="/call/:conversationId" element={<DirectCallScreen />} />
      </Routes>
    </MemoryRouter>,
  )
  await settle()
  return view
}
function expectNoTermination() {
  expect(callApi.endCall).not.toHaveBeenCalled()
  expect(callApi.cancelCall).not.toHaveBeenCalled()
  expect(callApi.rejectCall).not.toHaveBeenCalled()
  expect(sendBeaconCallTermination).not.toHaveBeenCalled()
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-12T00:00:00Z'))
  vi.resetAllMocks()
  state.listeners.clear()
  state.ready = true
  sessionStorage.clear()
  localStorage.clear()
  window.history.replaceState({}, '', '/call/conversation')
  useAuthStore.getState().setAccessToken('session-a')
  vi.mocked(callApi.getActiveCall).mockResolvedValue(call())
  vi.mocked(callApi.getCallById).mockResolvedValue(call())
  vi.mocked(callApi.getCallToken).mockResolvedValue(credentials)
  vi.mocked(callApi.endCall).mockResolvedValue(call({ status: 'COMPLETED' }))
  state.livekit.connect.mockResolvedValue(undefined)
  state.livekit.requestMediaPermissions.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.clearAllTimers()
  vi.useRealTimers()
  useAuthStore.getState().reset()
})

describe('direct call socket recovery', () => {
  it.each(['voice', 'video'])(
    'preserves the %s media room, screen and elapsed time while signaling renews',
    async (media) => {
      const snapshot = call({ media: media === 'video' ? 'VIDEO' : 'VOICE' })
      vi.mocked(callApi.getActiveCall).mockResolvedValue(snapshot)
      vi.mocked(callApi.getCallById).mockResolvedValue(snapshot)
      await open('active', media)
      expect(state.livekit.connect).toHaveBeenCalledTimes(1)
      const stage = screen.getByTestId('stage')
      const track = stage.getAttribute('data-track')
      disconnect()
      expect(stage.getAttribute('data-phase')).toBe('active')
      expect(screen.getByText('chat.callReconnecting')).toBeTruthy()
      await act(() => vi.advanceTimersByTimeAsync(5_000))
      expect(stage.getAttribute('data-seconds')).toBe('65')
      expect(state.livekit.disconnect).not.toHaveBeenCalled()
      expectNoTermination()
      act(() => emit(SOCKET_LIFECYCLE_EVENTS.CONNECT))
      expect(callApi.getCallById).not.toHaveBeenCalled()
      await ready()
      expect(callApi.getCallById).toHaveBeenCalledExactlyOnceWith('direct-call')
      expect(screen.queryByText('chat.callReconnecting')).toBeNull()
      expect(stage.getAttribute('data-phase')).toBe('active')
      expect(stage.getAttribute('data-track')).toBe(track)
      expect(state.livekit.connect).toHaveBeenCalledTimes(1)
      expect(state.livekit.disconnect).not.toHaveBeenCalled()
      expect(callApi.getCallToken).toHaveBeenCalledTimes(1)
      expect(state.emit).not.toHaveBeenCalled()
      expectNoTermination()
    },
  )

  it('recovers a missed acceptance after ready without calling Accept or creating another call', async () => {
    vi.mocked(callApi.getActiveCall).mockResolvedValue(
      call({ status: 'RINGING', answeredAt: null }),
    )
    await open('ringing')
    expect(state.livekit.connect).not.toHaveBeenCalled()
    disconnect()
    await ready()
    expect(screen.getByTestId('stage').getAttribute('data-phase')).toBe('active')
    expect(state.livekit.connect).toHaveBeenCalledExactlyOnceWith(
      credentials.serverUrl,
      credentials.token,
      'VOICE',
    )
    expect(callApi.acceptCall).not.toHaveBeenCalled()
    expect(callApi.initiateCall).not.toHaveBeenCalled()
    expectNoTermination()
  })

  it('does not connect twice when acceptance and recovery resolve together', async () => {
    vi.mocked(callApi.getActiveCall).mockResolvedValue(
      call({ status: 'RINGING', answeredAt: null }),
    )
    const snapshot = deferred<CallResponse>()
    vi.mocked(callApi.getCallById).mockReturnValue(snapshot.promise)
    await open('ringing')
    disconnect()
    await ready()
    act(() => {
      snapshot.resolve(call())
      emit(REALTIME_EVENTS.CALL_ACCEPTED, {
        callId: 'direct-call',
        acceptedBy: 'peer',
        answeredAt: call().answeredAt,
        livekit: credentials,
      })
    })
    await settle()
    expect(state.livekit.connect).toHaveBeenCalledTimes(1)
    expectNoTermination()
  })

  it.each<CallStatus>(['COMPLETED', 'FAILED', 'CANCELLED', 'REJECTED', 'MISSED'])(
    'applies a missed %s snapshot after ready without sending another termination',
    async (status) => {
      await open()
      vi.mocked(callApi.getCallById).mockResolvedValue(call({ status, durationSecs: 60 }))
      disconnect()
      await ready()
      expect(screen.getByTestId('stage').getAttribute('data-phase')).toBe('ended')
      expect(state.livekit.disconnect).toHaveBeenCalledTimes(1)
      expectNoTermination()
    },
  )

  it('retries a temporary recovery read failure while keeping media active', async () => {
    vi.mocked(callApi.getCallById)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(call())
    await open()
    disconnect()
    await ready()
    expect(state.livekit.disconnect).not.toHaveBeenCalled()
    expect(screen.getByTestId('stage').getAttribute('data-phase')).toBe('active')
    await act(() => vi.advanceTimersByTimeAsync(DIRECT_CALL_RECOVERY_RETRY_MS))
    expect(callApi.getCallById).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('chat.callReconnecting')).toBeNull()
    expectNoTermination()
  })

  it('ignores a response from the old socket after another disconnect', async () => {
    const old = deferred<CallResponse>()
    vi.mocked(callApi.getCallById).mockReturnValueOnce(old.promise).mockResolvedValueOnce(call())
    await open()
    disconnect()
    await ready()
    disconnect()
    await ready()
    old.resolve(call({ status: 'COMPLETED' }))
    await settle()
    expect(screen.getByTestId('stage').getAttribute('data-phase')).toBe('active')
    expect(state.livekit.disconnect).not.toHaveBeenCalled()
    expectNoTermination()
  })

  it('does not revive media when the user hangs up while recovery is pending', async () => {
    const snapshot = deferred<CallResponse>()
    vi.mocked(callApi.getCallById).mockReturnValue(snapshot.promise)
    await open()
    disconnect()
    await ready()
    fireEvent.click(screen.getByText('Hang up'))
    snapshot.resolve(call())
    await settle()
    expect(screen.getByTestId('stage').getAttribute('data-phase')).toBe('ended')
    expect(state.livekit.connect).toHaveBeenCalledTimes(1)
    expect(callApi.endCall).toHaveBeenCalledExactlyOnceWith('direct-call', 'NORMAL')
  })

  it('ignores old-session recovery when authentication changes', async () => {
    const snapshot = deferred<CallResponse>()
    vi.mocked(callApi.getCallById).mockReturnValue(snapshot.promise)
    await open()
    disconnect()
    await ready()
    useAuthStore.getState().setAccessToken('session-b')
    snapshot.resolve(call({ status: 'COMPLETED' }))
    await settle()
    expect(state.livekit.disconnect).not.toHaveBeenCalled()
    expect(screen.getByTestId('stage').getAttribute('data-phase')).toBe('active')
  })

  it('cleans up recovery retries and listeners when the call screen unmounts', async () => {
    vi.mocked(callApi.getCallById).mockRejectedValue(new Error('offline'))
    const view = await open()
    disconnect()
    await ready()
    view.unmount()
    await act(() => vi.advanceTimersByTimeAsync(15_000))
    expect(callApi.getCallById).toHaveBeenCalledTimes(1)
    expect(state.listeners.get(REALTIME_EVENTS.READY)?.size).toBe(0)
    expect(state.listeners.get(SOCKET_LIFECYCLE_EVENTS.DISCONNECT)?.size).toBe(0)
    expectNoTermination()
  })
})
