// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { CALL_WINDOW_LOAD_FAILED, CALL_WINDOW_READY } from '../utils/callWindow'
import { CallProvider, useCall } from './CallContext'

const { openCallWindow, playIncomingRingtone, errorToast, getActiveCall } = vi.hoisted(() => ({
  openCallWindow: vi.fn(),
  playIncomingRingtone: vi.fn(() => vi.fn()),
  errorToast: vi.fn(),
  getActiveCall: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { error: errorToast } }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: translate }),
}))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ status: 'authenticated', user: { id: 'viewer' } }),
}))
vi.mock('@/lib/socket', () => ({
  getChatSocket: () => ({ on: vi.fn(), off: vi.fn() }),
}))
vi.mock('../utils/callSounds', () => ({ playIncomingRingtone }))
vi.mock('../utils/callWindow', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/callWindow')>()),
  openCallWindow,
}))
vi.mock('../api/call.api', () => ({ callApi: { getActiveCall } }))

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
  vi.clearAllMocks()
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
