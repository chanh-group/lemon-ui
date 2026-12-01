// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallResponse } from '../types/call.types'
import { groupCallsByDay } from '../utils/history'
import { useCallHistory } from './useCallHistory'

const mocks = vi.hoisted(() => ({
  listCalls: vi.fn(),
  auth: { userId: 'caller' },
}))

vi.mock('../api/call.api', () => ({ callApi: { listCalls: mocks.listCalls } }))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ user: { id: mocks.auth.userId }, status: 'authenticated' }),
}))

const call = (id: string): CallResponse => ({
  id,
  conversationId: 'conversation',
  callerId: 'caller',
  calleeId: 'callee',
  caller: { id: 'caller', username: 'caller' },
  callee: { id: 'callee', username: 'callee' },
  media: 'VIDEO',
  status: 'COMPLETED',
  startedAt: '2026-11-30T10:00:00Z',
  answeredAt: '2026-11-30T10:00:10Z',
  endedAt: '2026-11-30T10:01:00Z',
  durationSecs: 50,
})

let client: QueryClient
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.userId = 'caller'
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mocks.listCalls.mockImplementation(({ cursor }: { cursor?: string }) =>
    Promise.resolve(
      cursor
        ? { items: [call('call-49'), call('call-50'), call('call-51')], hasMore: false }
        : {
            items: Array.from({ length: 50 }, (_, index) => call(`call-${index}`)),
            hasMore: true,
            nextCursor: 'next',
          },
    ),
  )
})

afterEach(() => client.clear())

describe('useCallHistory', () => {
  it('loads beyond 50 calls, merges the day, and removes overlapping call IDs', async () => {
    const { result } = renderHook(() => useCallHistory(), { wrapper })
    await waitFor(() => expect(result.current.calls).toHaveLength(50))
    expect(result.current.hasNextPage).toBe(true)

    await act(async () => {
      await result.current.fetchNextPage()
    })
    expect(mocks.listCalls).toHaveBeenLastCalledWith({ limit: 50, cursor: 'next' })
    await waitFor(() => expect(result.current.calls).toHaveLength(52))
    expect(groupCallsByDay(result.current.calls)).toHaveLength(1)
    expect(result.current.calls[51]).toMatchObject({ id: 'call-51', kind: 'video' })
  })

  it('maps direction and peer for the authenticated viewer after account change', async () => {
    const { result, rerender } = renderHook(() => useCallHistory(), { wrapper })
    await waitFor(() => expect(result.current.calls).toHaveLength(50))
    expect(result.current.calls[0]).toMatchObject({ direction: 'outgoing', name: 'callee' })

    mocks.auth.userId = 'callee'
    rerender()
    await waitFor(() =>
      expect(result.current.calls[0]).toMatchObject({ direction: 'incoming', name: 'caller' }),
    )
  })
})
