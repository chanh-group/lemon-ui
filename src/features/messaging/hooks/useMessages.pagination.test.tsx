// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useConversationMessagesQuery, windowHasLatest } from './useMessages'
import type { MessageResponse } from '../types/message.types'

const mocks = vi.hoisted(() => ({ list: vi.fn() }))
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
  client.clear()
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
