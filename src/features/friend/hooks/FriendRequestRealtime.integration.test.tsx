// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, cleanup, render, waitFor } from '@testing-library/react'

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { REALTIME_EVENTS, SOCKET_LIFECYCLE_EVENTS } from '@/domain/realtime/constants'
import { queryKeys } from '@/infrastructure/query/keys'
import { FriendRequestRealtime } from './FriendRequestRealtime'

const mocks = vi.hoisted(() => ({ getSocket: vi.fn(), connect: vi.fn() }))

vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ status: 'authenticated' }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/lib/socket', () => ({
  getChatSocket: mocks.getSocket,
  connectChatSocket: mocks.connect,
  disconnectChatSocket: vi.fn(),
}))

function createSocket() {
  const listeners = new Map<string, Set<() => void>>()
  return {
    on: vi.fn((event: string, listener: () => void) => {
      const handlers = listeners.get(event) ?? new Set()
      handlers.add(listener)
      listeners.set(event, handlers)
    }),
    off: vi.fn((event: string, listener: () => void) => listeners.get(event)?.delete(listener)),
    emit(event: string) {
      listeners.get(event)?.forEach((listener) => listener())
    },
  }
}

const keys = [
  queryKeys.chat.friendRequests,
  queryKeys.chat.conversations,
  queryKeys.chat.friends,
] as const

let socket: ReturnType<typeof createSocket>
let queryClient: QueryClient
let fetchData: Mock<(queryKey: readonly string[]) => Promise<unknown>>

function QueryObserver({ queryKey }: { queryKey: readonly string[] }) {
  useQuery({ queryKey, queryFn: () => fetchData(queryKey), staleTime: Infinity })
  return null
}

function QueryObservers() {
  return keys.map((queryKey) => <QueryObserver key={queryKey.join(':')} queryKey={queryKey} />)
}

function renderRealtime() {
  return render(
    <QueryClientProvider client={queryClient}>
      <FriendRequestRealtime />
      <QueryObservers />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  socket = createSocket()
  mocks.getSocket.mockReturnValue(socket)
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  for (const queryKey of keys) queryClient.setQueryData(queryKey, { cached: true })
  fetchData = vi.fn(async (_queryKey: readonly string[]) => ({ refreshed: true }))
})

afterEach(() => {
  cleanup()
  queryClient.clear()
})

describe('FriendRequestRealtime reconnect', () => {
  it('keeps fresh initial READY quiet but resyncs cache written while offline', async () => {
    renderRealtime()

    act(() => socket.emit(REALTIME_EVENTS.READY))
    expect(fetchData).not.toHaveBeenCalled()

    act(() => socket.emit(SOCKET_LIFECYCLE_EVENTS.DISCONNECT))
    for (const queryKey of keys)
      queryClient.setQueryData(queryKey, { cached: true, updatedOffline: true })
    act(() => socket.emit(REALTIME_EVENTS.READY))

    await waitFor(() => expect(fetchData).toHaveBeenCalledTimes(3))
    expect(fetchData.mock.calls.map(([queryKey]) => queryKey)).toEqual(
      expect.arrayContaining([...keys]),
    )
  })

  it('cancels in-flight pre-reconnect requests so their old results cannot win', async () => {
    const pending: Array<{ resolve: (value: unknown) => void }> = []
    fetchData = vi.fn(
      () =>
        new Promise((resolve) => {
          pending.push({ resolve })
        }),
    )
    renderRealtime()

    act(() => {
      void queryClient.invalidateQueries({ queryKey: ['chat'] })
    })
    await waitFor(() => expect(pending).toHaveLength(3))

    act(() => socket.emit(SOCKET_LIFECYCLE_EVENTS.DISCONNECT))
    act(() => socket.emit(REALTIME_EVENTS.READY))
    await waitFor(() => expect(pending).toHaveLength(6))

    await act(async () => {
      pending.slice(0, 3).forEach(({ resolve }) => resolve({ value: 'old response' }))
      await Promise.resolve()
    })
    await act(async () => {
      pending.slice(3).forEach(({ resolve }) => resolve({ value: 'reconnected response' }))
    })

    await waitFor(() => {
      for (const queryKey of keys) {
        expect(queryClient.getQueryData(queryKey)).toEqual({ value: 'reconnected response' })
      }
    })
  })
})
