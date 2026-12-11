// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { REALTIME_EVENTS } from '@/domain/realtime/constants'
import { createQueryClient } from '@/infrastructure/query/client'
import { CALL_WINDOW_LOAD_FAILED, CALL_WINDOW_READY } from '../utils/callWindow'
import { CallProvider, useCall } from './CallContext'
import {
  friendRelationshipFixture,
  unavailableRelationshipFixture,
} from '@/features/friend/testing/relationshipFixtures'

const { openCallWindow, playIncomingRingtone, errorToast, getActiveCall, getCallById, authState } =
  vi.hoisted(() => ({
    openCallWindow: vi.fn(),
    playIncomingRingtone: vi.fn(() => vi.fn()),
    errorToast: vi.fn(),
    getActiveCall: vi.fn(),
    getCallById: vi.fn(),
    authState: {
      status: 'authenticated' as 'authenticated' | 'anonymous' | 'restoring',
      userId: 'viewer' as string | undefined,
    },
  }))

const listeners = new Map<string, Set<(payload: unknown) => void>>()
const socket = {
  on(event: string, listener: (payload: unknown) => void) {
    const handlers = listeners.get(event) ?? new Set()
    handlers.add(listener)
    listeners.set(event, handlers)
  },
  off(event: string, listener: (payload: unknown) => void) {
    listeners.get(event)?.delete(listener)
  },
  emit(event: string, payload?: unknown) {
    listeners.get(event)?.forEach((listener) => listener(payload))
  },
}

vi.mock('sonner', () => ({ toast: { error: errorToast, info: vi.fn() } }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: translate }),
}))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => authState,
}))
vi.mock('@/lib/socket', () => ({
  getChatSocket: () => socket,
}))
vi.mock('../utils/callSounds', () => ({ playIncomingRingtone }))
vi.mock('../utils/callWindow', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/callWindow')>()),
  openCallWindow,
}))
vi.mock('../api/call.api', () => ({ callApi: { getActiveCall, getCallById } }))

function translate(key: string) {
  return key
}

function IncomingCallProbe() {
  const { incomingCall, isOpeningIncomingCall, acceptIncomingCall } = useCall()
  if (!incomingCall) return null
  return (
    <button type="button" disabled={isOpeningIncomingCall} onClick={() => acceptIncomingCall()}>
      Answer
    </button>
  )
}

afterEach(() => {
  cleanup()
  listeners.clear()
  vi.clearAllMocks()
  getActiveCall.mockReset()
  getCallById.mockReset()
  authState.status = 'authenticated'
  authState.userId = 'viewer'
})

it('keeps the invitation until the matching popup is ready and retries after a chunk failure', async () => {
  const firstPopup = { closed: false, close: vi.fn() }
  const secondPopup = { closed: false, close: vi.fn() }
  openCallWindow.mockReturnValueOnce(firstPopup).mockReturnValueOnce(secondPopup)
  getActiveCall.mockResolvedValue({
    id: 'call-id',
    conversationId: 'conversation-id',
    callerId: 'caller-id',
    media: 'VOICE',
    status: 'RINGING',
    caller: { username: 'caller' },
    relationship: friendRelationshipFixture,
  })

  render(
    <QueryClientProvider client={new QueryClient()}>
      <CallProvider>
        <IncomingCallProbe />
      </CallProvider>
    </QueryClientProvider>,
  )
  const answer = await screen.findByRole<HTMLButtonElement>('button', { name: 'Answer' })
  const send = (
    type: string,
    source: typeof firstPopup,
    { origin = window.location.origin, callId = 'call-id' } = {},
  ) =>
    fireEvent(
      window,
      new MessageEvent('message', {
        origin,
        source: source as unknown as Window,
        data: { type, callId },
      }),
    )

  fireEvent.click(answer)
  expect(answer.disabled).toBe(true)
  expect(openCallWindow).toHaveBeenCalledTimes(1)
  send(CALL_WINDOW_READY, firstPopup, { origin: 'https://other.example' })
  send(CALL_WINDOW_READY, secondPopup)
  send(CALL_WINDOW_READY, firstPopup, { callId: 'unrelated-call' })
  expect(answer.disabled).toBe(true)

  send(CALL_WINDOW_LOAD_FAILED, firstPopup)
  expect(firstPopup.close).toHaveBeenCalledOnce()
  expect(answer.disabled).toBe(false)
  expect(errorToast).toHaveBeenCalledWith('chat.callWindowLoadError')
  expect(playIncomingRingtone).toHaveBeenCalledTimes(2)

  fireEvent.click(answer)
  expect(openCallWindow).toHaveBeenCalledTimes(2)
  send(CALL_WINDOW_READY, firstPopup)
  expect(answer.disabled).toBe(true)
  send(CALL_WINDOW_READY, secondPopup)
  expect(screen.queryByRole('button', { name: 'Answer' })).toBeNull()
  expect(secondPopup.close).not.toHaveBeenCalled()
})

it('waits for user.id before fetching active call and drops stale responses across auth generation changes', async () => {
  authState.status = 'authenticated'
  authState.userId = undefined
  let resolveActive!: (value: unknown) => void
  getActiveCall.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveActive = resolve
      }),
  )

  const client = new QueryClient()
  const { rerender } = render(
    <QueryClientProvider client={client}>
      <CallProvider>
        <IncomingCallProbe />
      </CallProvider>
    </QueryClientProvider>,
  )

  expect(getActiveCall).not.toHaveBeenCalled()

  authState.userId = 'viewer'
  rerender(
    <QueryClientProvider client={client}>
      <CallProvider>
        <IncomingCallProbe />
      </CallProvider>
    </QueryClientProvider>,
  )

  await waitFor(() => expect(getActiveCall).toHaveBeenCalledTimes(1))

  // Simulate session change / logout before the active call response settles
  await act(async () => {
    useAuthStore.getState().markAnonymous()
    resolveActive(ringingCall)
  })
  expect(playIncomingRingtone).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Answer' })).toBeNull()
})

const ringingCall = {
  id: 'late-call',
  conversationId: 'conv-1',
  callerId: 'caller-1',
  calleeId: 'viewer',
  media: 'VOICE',
  status: 'RINGING',
  caller: { username: 'caller' },
  relationship: friendRelationshipFixture,
}

function renderCallProvider(client: QueryClient) {
  render(
    <QueryClientProvider client={client}>
      <CallProvider>
        <IncomingCallProbe />
      </CallProvider>
    </QueryClientProvider>,
  )
}

it('retries a transient active-call failure and recovers the invitation once', async () => {
  const client = createQueryClient()
  client.setQueryDefaults(['calls', 'active'], { retryDelay: 0 })
  getActiveCall.mockRejectedValueOnce({ status: 503 }).mockResolvedValueOnce(ringingCall)
  renderCallProvider(client)

  await screen.findByRole('button', { name: 'Answer' })
  expect(getActiveCall).toHaveBeenCalledTimes(2)
  expect(playIncomingRingtone).toHaveBeenCalledOnce()
})

it('ignores a ringing response that arrives after cancellation in the same session', async () => {
  let resolveActive!: (value: unknown) => void
  getActiveCall.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveActive = resolve
      }),
  )
  renderCallProvider(new QueryClient())
  await waitFor(() => expect(getActiveCall).toHaveBeenCalledOnce())

  await act(async () => {
    socket.emit(REALTIME_EVENTS.CALL_CANCELLED, { callId: ringingCall.id })
    resolveActive(ringingCall)
  })

  expect(playIncomingRingtone).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Answer' })).toBeNull()
})

it('does not ring for a recovered invitation whose BE capability denies acceptance', async () => {
  getActiveCall.mockResolvedValue({ ...ringingCall, relationship: unavailableRelationshipFixture })
  renderCallProvider(new QueryClient())
  await waitFor(() => expect(getActiveCall).toHaveBeenCalledOnce())
  await act(async () => {})
  expect(playIncomingRingtone).not.toHaveBeenCalled()
})

it('does not resurrect an incoming invitation when terminal arrives before its metadata response', async () => {
  getActiveCall.mockResolvedValue(null)
  let resolve!: (value: unknown) => void
  getCallById.mockImplementation(
    () =>
      new Promise((yes) => {
        resolve = yes
      }),
  )
  renderCallProvider(new QueryClient())
  await act(async () => socket.emit(REALTIME_EVENTS.CALL_INCOMING, { callId: ringingCall.id }))
  expect(getCallById).toHaveBeenCalledWith(ringingCall.id)
  await act(async () => {
    socket.emit(REALTIME_EVENTS.CALL_ENDED, { callId: ringingCall.id })
    resolve(ringingCall)
  })
  expect(playIncomingRingtone).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Answer' })).toBeNull()
  await act(async () => socket.emit(REALTIME_EVENTS.CALL_INCOMING, { callId: ringingCall.id }))
  expect(getCallById).toHaveBeenCalledOnce()
})
