// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CallProvider } from '@/features/call/context/CallContext'
import { queryKeys } from '@/infrastructure/query/keys'
import {
  prefetchConversationMessages,
  useConversationMessagesQuery,
  windowHasLatest,
} from './useMessages'
import type { MessageResponse } from '../types/message.types'

const mocks = vi.hoisted(() => ({ list: vi.fn(), getSocket: vi.fn() }))
vi.mock('@/lib/socket', () => ({ getChatSocket: mocks.getSocket }))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ status: 'authenticated', user: { id: 'viewer' } }),
}))
vi.mock('@/features/call/api/call.api', () => ({
  callApi: { getActiveCall: vi.fn().mockResolvedValue(null) },
}))
vi.mock('@/features/messaging/api/message.api', () => ({
  getConversationMessages: mocks.list,
}))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

function message(id: string): MessageResponse {
  return {
    id,
    conversationId: 'c',
    senderId: 'other',
    kind: 'TEXT',
    body: id,
    replyToId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    editedAt: null,
    deletedAt: null,
  }
}

/** Mỗi cursor trả về 30 tin "cũ dần", như API thật. */
function stubPages() {
  mocks.list.mockImplementation((_conversationId: string, cursor?: string) => {
    const base = cursor ? Number(cursor) : 0
    const items = Array.from({ length: 30 }, (_, i) => message(`m-${base + i}`))
    return Promise.resolve({
      items,
      hasMore: base + 30 < 300,
      nextCursor: String(base + 30),
    })
  })
}

let client: QueryClient
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

beforeEach(() => {
  vi.clearAllMocks()
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  stubPages()
})
afterEach(() => {
  cleanup()
  client.clear()
})

describe('call timeline invalidation', () => {
  it.each(['call:timeline-updated', 'connect'])(
    'refreshes an inactive timeline after %s',
    async (event) => {
      const listeners = new Map<string, (payload?: { conversationId: string }) => void>()
      mocks.getSocket.mockReturnValue({
        on: (name: string, listener: (payload?: { conversationId: string }) => void) =>
          listeners.set(name, listener),
        off: (name: string) => listeners.delete(name),
      })
      render(<CallProvider>{null}</CallProvider>, { wrapper })
      const first = renderHook(() => useConversationMessagesQuery('c'), { wrapper })
      await waitFor(() => expect(first.result.current.data?.pages.length).toBe(3))
      first.unmount()
      const callsBefore = mocks.list.mock.calls.length
      mocks.list.mockImplementation((_id: string, cursor?: string) =>
        Promise.resolve({
          items: cursor ? [] : [{ ...message('call-1'), kind: 'CALL', callId: 'call-1' }],
          hasMore: false,
        }),
      )

      act(() => listeners.get(event)?.({ conversationId: 'c' }))
      expect(client.getQueryState(queryKeys.chat.messages('c'))?.isInvalidated).toBe(true)
      expect(mocks.list).toHaveBeenCalledTimes(callsBefore)

      const reopened = renderHook(() => useConversationMessagesQuery('c'), { wrapper })
      await waitFor(() => expect(reopened.result.current.data?.pages[0].items[0].id).toBe('call-1'))
    },
  )

  it('does not refetch a stale timeline on mount without invalidation', async () => {
    const first = renderHook(() => useConversationMessagesQuery('c'), { wrapper })
    await waitFor(() => expect(first.result.current.data?.pages.length).toBe(3))
    first.unmount()
    const data = client.getQueryData(queryKeys.chat.messages('c'))
    client.setQueryData(queryKeys.chat.messages('c'), data, { updatedAt: 1 })
    const callsBefore = mocks.list.mock.calls.length
    const reopened = renderHook(() => useConversationMessagesQuery('c'), { wrapper })
    await waitFor(() => expect(reopened.result.current.data?.pages.length).toBe(3))
    expect(mocks.list).toHaveBeenCalledTimes(callsBefore)
  })

  it('prefetches a recently invalidated timeline', async () => {
    const first = renderHook(() => useConversationMessagesQuery('c'), { wrapper })
    await waitFor(() => expect(first.result.current.data?.pages.length).toBe(3))
    first.unmount()
    await client.invalidateQueries({ queryKey: queryKeys.chat.messages('c') })
    const callsBefore = mocks.list.mock.calls.length
    await prefetchConversationMessages(client, 'c')
    expect(mocks.list.mock.calls.length).toBeGreaterThan(callsBefore)
  })
})

describe('message history window', () => {
  it('keeps every loaded page while scrolling back through history', async () => {
    const { result } = renderHook(() => useConversationMessagesQuery('c'), { wrapper })

    // Mở hội thoại: trang hiện tại + 2 trang cũ (INITIAL_MESSAGE_BUFFER_PAGES).
    await waitFor(() => expect(result.current.data?.pages.length).toBeGreaterThanOrEqual(3))
    expect(windowHasLatest(result.current.data)).toBe(true)

    // Cuộn lên: tải thêm trang cũ thứ 4.
    await result.current.fetchNextPage()
    await waitFor(() => expect(result.current.data?.pages.length).toBe(4))

    // Trang mới nhất KHÔNG bị loại bỏ: cuộn xuống không phải tải lại gì cả.
    expect(windowHasLatest(result.current.data)).toBe(true)
    const items = result.current.data?.pages.flatMap((page) => page.items) ?? []
    expect(items.some((item) => item.id === 'm-0')).toBe(true)

    // Và không có request nào phát sinh khi "cuộn xuống" phần đã tải.
    const callsBefore = mocks.list.mock.calls.length
    await result.current.fetchNextPage()
    await waitFor(() => expect(result.current.data?.pages.length).toBe(5))
    expect(mocks.list.mock.calls.length).toBe(callsBefore + 1)
    expect(windowHasLatest(result.current.data)).toBe(true)
  })
})
