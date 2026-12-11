// @vitest-environment happy-dom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REALTIME_EVENTS } from '@/domain/realtime/constants'
import {
  friendRelationshipFixture,
  unavailableRelationshipFixture,
} from '@/features/friend/testing/relationshipFixtures'
import { DirectCallScreen } from './DirectCallScreen'
const f = vi.hoisted(() => ({
  getActiveCall: vi.fn(),
  initiateCall: vi.fn(),
  acceptCall: vi.fn(),
  getCallById: vi.fn(),
  getCallToken: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
  requestMediaPermissions: vi.fn(),
}))
const handlers = new Map<string, (event: unknown) => unknown>()
const socket = {
  on: (key: string, fn: (event: unknown) => unknown) => handlers.set(key, fn),
  off: (key: string) => handlers.delete(key),
}
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: translate }),
}))
function translate(key: string) {
  return key
}
vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn() } }))
vi.mock('@/features/auth/api', () => ({ useAuth: () => ({ user: { id: 'me' } }) }))
vi.mock('@/features/conversation/hooks/useConversations', () => ({
  useConversationQuery: () => ({ data: { isGroup: false, name: 'Peer' }, isPending: false }),
}))
vi.mock('@/lib/socket', () => ({ getChatSocket: () => socket, isChatSocketReady: () => true }))
vi.mock('../../api/call.api', () => ({
  callApi: f,
  isBenignCallStateError: () => false,
  sendBeaconCallTermination: vi.fn(),
}))
vi.mock('../../hooks/useLiveKitCall', () => ({ useLiveKitCall: () => f }))

vi.mock('../../utils/callSounds', () => ({
  playConnectedTone: vi.fn(),
  playHangupTone: vi.fn(),
  playOutgoingDialingSound: () => vi.fn(),
}))
vi.mock('./VoiceCallStage', () => ({
  VoiceCallStage: ({ phase }: { phase: string }) => <p>{phase}</p>,
}))
vi.mock('./VideoCallStage', () => ({ VideoCallStage: () => null }))
vi.mock('./CallControls', () => ({ CallControls: () => null }))
const ringing = {
  id: 'call',
  conversationId: 'conversation',
  callerId: 'me',
  calleeId: 'peer',
  status: 'RINGING',
  media: 'VOICE',
  relationship: friendRelationshipFixture,
}
const accepted = { ...ringing, status: 'ACCEPTED', answeredAt: '2026-12-11T00:00:00Z' }
const credentials = { serverUrl: 'ws://local.test', room: 'call', token: 'current-token' }
const event = {
  callId: 'call',
  answeredAt: accepted.answeredAt,
  livekit: { ...credentials, token: 'stale-event-token' },
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}
function open(query = '?state=ringing') {
  render(
    <MemoryRouter initialEntries={['/call/conversation' + query]}>
      <Routes>
        <Route path="/call/:conversationId" element={<DirectCallScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  handlers.clear()
  f.getActiveCall.mockResolvedValue(null)
  f.initiateCall.mockResolvedValue(ringing)
  f.getCallById.mockResolvedValue(accepted)
  f.getCallToken.mockResolvedValue(credentials)
  f.requestMediaPermissions.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
describe('late direct media responses', () => {
  it('uses current BE metadata and newly authorized credentials instead of the accepted event token', async () => {
    open()
    await waitFor(() => expect(f.initiateCall).toHaveBeenCalledOnce())
    await act(async () => {
      await handlers.get(REALTIME_EVENTS.CALL_ACCEPTED)?.(event)
    })
    expect(f.getCallById).toHaveBeenCalledWith('call')
    expect(f.getCallToken).toHaveBeenCalledWith('call')
    expect(f.connect).toHaveBeenCalledWith(credentials.serverUrl, credentials.token, 'VOICE')
  })
  it.each(['metadata', 'token'] as const)(
    'does not reconnect after Block while awaiting %s',
    async (boundary) => {
      const pending = deferred<typeof accepted & typeof credentials>()
      if (boundary === 'metadata') f.getCallById.mockReturnValue(pending.promise)
      else f.getCallToken.mockReturnValue(pending.promise)
      open()
      await waitFor(() => expect(f.initiateCall).toHaveBeenCalledOnce())
      let accepting: unknown
      act(() => {
        accepting = handlers.get(REALTIME_EVENTS.CALL_ACCEPTED)?.(event)
      })
      await waitFor(() =>
        expect(boundary === 'metadata' ? f.getCallById : f.getCallToken).toHaveBeenCalledOnce(),
      )
      await act(async () => {
        handlers.get(REALTIME_EVENTS.CALL_ENDED)?.({
          callId: 'call',
          reason: 'CONTACT_UNAVAILABLE',
          durationSecs: 0,
        })
        pending.resolve({ ...accepted, ...credentials })
        await accepting
      })
      expect(f.connect).not.toHaveBeenCalled()
      expect(f.disconnect).toHaveBeenCalled()
    },
  )
  it('does not connect a late callee accept response after receiving terminal state', async () => {
    const pending = deferred<typeof accepted & { livekit: typeof credentials }>()
    f.acceptCall.mockReturnValue(pending.promise)
    open('?state=active&callId=call')
    await waitFor(() => expect(f.acceptCall).toHaveBeenCalledOnce())
    await act(async () => {
      handlers.get(REALTIME_EVENTS.CALL_ENDED)?.({
        callId: 'call',
        reason: 'CONTACT_UNAVAILABLE',
        durationSecs: 0,
      })
      pending.resolve({ ...accepted, livekit: credentials })
    })
    expect(f.connect).not.toHaveBeenCalled()
    await act(async () => {
      await handlers.get(REALTIME_EVENTS.CALL_ACCEPTED)?.(event)
    })
    expect(f.getCallById).not.toHaveBeenCalled()
  })
  it('does not connect media when the accept response denies current contact capability', async () => {
    f.acceptCall.mockResolvedValue({
      ...accepted,
      relationship: unavailableRelationshipFixture,
      livekit: credentials,
    })
    open('?state=active&callId=call')
    await waitFor(() => expect(f.acceptCall).toHaveBeenCalledOnce())
    await act(async () => {})
    expect(f.connect).not.toHaveBeenCalled()
  })
})
