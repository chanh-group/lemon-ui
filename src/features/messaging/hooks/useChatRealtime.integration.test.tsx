// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/infrastructure/api/errors'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { queryKeys } from '@/infrastructure/query/keys'
import * as messageApi from '@/features/messaging/api/message.api'
import { refreshGroupCallCard } from '@/features/call/utils/groupTimeline'
import { deferred, groupSnapshot } from '@/features/call/testing/groupFixtures'
import type {
  MessageResponse,
  MessageTimelineResponse,
} from '@/features/messaging/types/message.types'
import { applyConfirmedRead, CHAT_QUERY_KEYS } from './useMessages'
import { useChatRealtime } from './useMessagingRealtime'

const mocks = vi.hoisted(() => ({
  getSocket: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
  isSocketReady: vi.fn(() => true),
  navigate: vi.fn(),
  getConversation: vi.fn(),
  getMembers: vi.fn(),
  getMessageChanges: vi.fn(),
  fetchMissedMessages: vi.fn(),
}))

vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ user: { id: 'viewer' }, userId: 'viewer', status: 'authenticated' }),
}))
vi.mock('react-i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-i18next')>()
  const t = (key: string) => key
  return { ...actual, useTranslation: () => ({ t }) }
})
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }))
vi.mock('@/lib/socket', () => ({
  getChatSocket: mocks.getSocket,
  connectChatSocket: mocks.connect,
  disconnectChatSocket: mocks.disconnect,
  isChatSocketReady: mocks.isSocketReady,
}))
vi.mock('@/features/conversation/api/conversation.api', () => ({
  getConversationById: mocks.getConversation,
  getGroupMembers: mocks.getMembers,
}))
vi.mock('@/features/messaging/api/message.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/messaging/api/message.api')>()),
  getConversationMessageChanges: mocks.getMessageChanges,
}))
vi.mock('@/features/messaging/utils/messageSync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/messaging/utils/messageSync')>()),
  fetchMissedMessages: mocks.fetchMissedMessages,
}))

function createSocket() {
  const listeners = new Map<string, Set<(value?: unknown) => void>>()
  const on = vi.fn((event: string, listener: (value?: unknown) => void) => {
    const handlers = listeners.get(event) ?? new Set()
    handlers.add(listener)
    listeners.set(event, handlers)
  })
  const off = vi.fn((event: string, listener: (value?: unknown) => void) => {
    listeners.get(event)?.delete(listener)
  })
  return {
    connected: false,
    active: false,
    io: { on: vi.fn(), off: vi.fn() },
    on,
    off,
    emit(event: string, value?: unknown) {
      listeners.get(event)?.forEach((listener) => listener(value))
    },
  }
}

let socket: ReturnType<typeof createSocket>
let queryClient: QueryClient
const group = { id: 'group-1', kind: 'GROUP', title: 'Fresh group' }

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
}

beforeEach(() => {
  vi.clearAllMocks()
  socket = createSocket()
  mocks.getSocket.mockReturnValue(socket)
  mocks.fetchMissedMessages.mockResolvedValue([])
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

afterEach(() => {
  cleanup()
  queryClient.clear()
})

describe('useChatRealtime reconnect access', () => {
  it.each(['realtime', 'reconnect'])(
    'does not restore a hidden call card from an older read after %s confirms its removal',
    async (source) => {
      const card: MessageResponse = {
        id: 'hidden-call',
        conversationId: group.id,
        senderId: 'peer',
        kind: 'CALL',
        body: null,
        replyToId: null,
        createdAt: '2026-11-20T00:00:00.000Z',
        editedAt: null,
        deletedAt: null,
        call: groupSnapshot(),
      }
      const timelineKey = CHAT_QUERY_KEYS.messages(group.id)
      const liveKey = CHAT_QUERY_KEYS.liveMessages(group.id)
      queryClient.setQueryData(timelineKey, {
        pages: [{ items: [card], hasMore: false, syncCursor: 'initial' }],
        pageParams: [{}],
      })
      queryClient.setQueryData(liveKey, [card])
      mocks.getConversation.mockResolvedValue(group)
      mocks.getMembers.mockResolvedValue([])
      const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })
      await waitFor(() => expect(result.current.conversationAccess).toBe('allowed'))
      const request = deferred<Awaited<ReturnType<typeof messageApi.getMessageWindow>>>()
      const read = vi.spyOn(messageApi, 'getMessageWindow').mockReturnValueOnce(request.promise)
      try {
        const refresh = refreshGroupCallCard(queryClient, group.id, card.id)
        if (source === 'realtime') {
          act(() => socket.emit('message:hidden', { conversationId: group.id, messageId: card.id }))
        } else {
          mocks.getMessageChanges.mockResolvedValueOnce({
            items: [],
            removedIds: [card.id],
            syncCursor: 'caught-up',
            hasMore: false,
          })
          act(() => {
            socket.emit('disconnect')
            socket.emit('ready')
          })
        }
        await waitFor(() => {
          expect(queryClient.getQueryData(timelineKey)).toMatchObject({ pages: [{ items: [] }] })
          expect(queryClient.getQueryData(liveKey)).toEqual([])
        })
        await act(async () => {
          request.resolve({ items: [card], hasMore: false, hasMoreNewer: false })
          await refresh
        })
        expect(queryClient.getQueryData(timelineKey)).toMatchObject({ pages: [{ items: [] }] })
        expect(queryClient.getQueryData(liveKey)).toEqual([])
      } finally {
        read.mockRestore()
      }
    },
  )

  it('applies one reconnect page to old messages and saves its cursor without refetching the timeline', async () => {
    const message = (id: string, body: string): MessageResponse => ({
      id,
      body,
      conversationId: group.id,
      senderId: 'peer',
      kind: 'TEXT',
      replyToId: null,
      createdAt: '2026-11-20T00:00:00.000Z',
      editedAt: null,
      deletedAt: null,
    })
    const reply = {
      ...message('reply', 'My reply'),
      replyToId: 'target',
      replyTarget: {
        id: 'target',
        senderId: 'peer',
        kind: 'TEXT' as const,
        body: null,
        deletedAt: '2026-11-20T00:30:00.000Z',
      },
    }
    const cached = [
      message('edit', 'Before edit'),
      message('hide', 'Hidden text'),
      message('revoke', 'Revoked text'),
      reply,
    ]
    const queryKey = CHAT_QUERY_KEYS.messages(group.id)
    queryClient.setQueryData(queryKey, {
      pages: [{ items: cached, hasMore: false, syncCursor: 'initial' }],
      pageParams: [{}],
    })
    mocks.getConversation.mockResolvedValue(group)
    mocks.getMembers.mockResolvedValue([])
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })
    await waitFor(() => expect(result.current.conversationAccess).toBe('allowed'))
    expect(mocks.getMessageChanges).not.toHaveBeenCalled()

    mocks.getMessageChanges.mockResolvedValueOnce({
      items: [
        message('edit', 'After edit'),
        { ...message('revoke', ''), body: null, deletedAt: '2026-11-20T01:00:00.000Z' },
        message('new', 'While offline'),
        { ...reply, replyTarget: { ...reply.replyTarget, body: 'Old quote', deletedAt: null } },
      ],
      createdIds: ['new'],
      removedIds: ['hide'],
      syncCursor: 'caught-up',
      hasMore: false,
    })
    act(() => {
      socket.emit('disconnect')
      socket.emit('ready')
    })
    await waitFor(() =>
      expect(queryClient.getQueryData(queryKey)).toMatchObject({
        pages: [
          {
            syncCursor: 'caught-up',
            items: [
              { id: 'edit', body: 'After edit' },
              { id: 'revoke', body: null },
              { id: 'reply', replyTarget: { body: null, deletedAt: reply.replyTarget.deletedAt } },
            ],
          },
        ],
      }),
    )
    expect(mocks.getMessageChanges).toHaveBeenCalledExactlyOnceWith(group.id, 'initial')
    expect(invalidate).not.toHaveBeenCalledWith(
      expect.objectContaining({ queryKey }),
      expect.anything(),
    )
    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.liveMessages(group.id))).toEqual([
      message('new', 'While offline'),
    ])
  })

  const realtimeTime = '2026-11-20T00:01:00.000Z'
  const reactions = [{ emoji: '👍', count: 1, userIds: ['peer'] }]

  it.each([
    {
      event: 'message:revoked',
      payload: { id: 'offline', deletedAt: realtimeTime },
      expected: { body: null, deletedAt: realtimeTime },
      expectedQuote: { body: null, deletedAt: realtimeTime },
    },
    {
      event: 'message:updated',
      payload: { id: 'offline', body: 'Edited live', editedAt: realtimeTime },
      expected: { body: 'Edited live', editedAt: realtimeTime },
      expectedQuote: { body: 'Edited live', deletedAt: null },
    },
    {
      event: 'message:reaction',
      payload: { messageId: 'offline', userId: 'peer', emoji: '👍', reactions },
      expected: { reactions },
      expectedQuote: { body: 'Before reconnect', deletedAt: null },
    },
  ])('retains $event when the message arrives in a delayed delta', async (test) => {
    const offline: MessageResponse = {
      id: 'offline',
      conversationId: group.id,
      senderId: 'peer',
      kind: 'TEXT',
      body: 'Before reconnect',
      createdAt: '2026-11-20T00:00:00.000Z',
      editedAt: null,
      deletedAt: null,
      replyToId: null,
      reactions: [],
    }
    const reply: MessageResponse = {
      ...offline,
      id: 'reply',
      body: 'Reply to the offline message',
      replyToId: offline.id,
      replyTarget: {
        id: offline.id,
        senderId: offline.senderId,
        kind: 'TEXT',
        body: offline.body,
        deletedAt: null,
      },
    }
    const queryKey = CHAT_QUERY_KEYS.messages(group.id)
    const liveKey = CHAT_QUERY_KEYS.liveMessages(group.id)
    queryClient.setQueryData(queryKey, {
      pages: [{ items: [], hasMore: false, syncCursor: 'initial' }],
      pageParams: [{}],
    })
    mocks.getConversation.mockResolvedValue(group)
    mocks.getMembers.mockResolvedValue([])
    let resolveDelta!: (response: MessageTimelineResponse) => void
    mocks.getMessageChanges.mockReturnValueOnce(
      new Promise<MessageTimelineResponse>((resolve) => {
        resolveDelta = resolve
      }),
    )
    const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })
    await waitFor(() => expect(result.current.conversationAccess).toBe('allowed'))

    act(() => {
      socket.emit('disconnect')
      socket.emit('ready')
    })
    await waitFor(() => expect(mocks.getMessageChanges).toHaveBeenCalledOnce())
    await act(async () => {
      socket.emit(test.event, { ...test.payload, conversationId: group.id })
      resolveDelta({
        items: [offline, reply],
        createdIds: [offline.id, reply.id],
        syncCursor: 'caught-up',
        hasMore: false,
      })
    })

    expect(queryClient.getQueryData(queryKey)).toMatchObject({
      pages: [{ syncCursor: 'caught-up' }],
    })
    expect(queryClient.getQueryData<MessageResponse[]>(liveKey)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: offline.id, ...test.expected }),
        expect.objectContaining({
          id: reply.id,
          replyTarget: expect.objectContaining(test.expectedQuote),
        }),
      ]),
    )
  })

  it('shares startup access verification with the first socket ready event', async () => {
    let resolveConversation!: (value: typeof group) => void
    mocks.getConversation.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveConversation = resolve
        }),
    )
    mocks.getMembers.mockResolvedValue([])
    const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })
    await waitFor(() => expect(mocks.getConversation).toHaveBeenCalledOnce())

    await act(async () => {
      socket.emit('ready')
      resolveConversation(group)
    })

    expect(result.current.conversationAccess).toBe('allowed')
    expect(mocks.getConversation).toHaveBeenCalledOnce()
  })

  it('refreshes the timeline when the server cannot use the missed-message cursor', async () => {
    const friend = { id: 'friend-1', kind: 'DIRECT' }
    const queryKey = queryKeys.chat.messages(friend.id)
    queryClient.setQueryData(queryKeys.chat.conversations, [friend])
    queryClient.setQueryData(queryKey, {
      pages: [{ items: [{ id: 'old-message' }], hasMore: false }],
      pageParams: [undefined],
    })
    mocks.fetchMissedMessages.mockRejectedValueOnce(
      new ApiError('MESSAGE_NOT_FOUND', 404, 'Missing cursor'),
    )
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useChatRealtime(friend.id), { wrapper })

    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith(
        { queryKey },
        { cancelRefetch: false, throwOnError: true },
      ),
    )
  })

  it('removes an inaccessible group and ignores late messages after an offline removal', async () => {
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [group])
    queryClient.setQueryData(CHAT_QUERY_KEYS.messages(group.id), {
      pages: [{ items: [{ id: 'old-message' }], hasMore: false }],
      pageParams: [undefined],
    })
    queryClient.setQueryData(CHAT_QUERY_KEYS.liveMessages(group.id), [{ id: 'old-message' }])
    queryClient.setQueryData(queryKeys.chat.groupMembers(group.id), [{ userId: 'viewer' }])
    mocks.getConversation.mockRejectedValue(new ApiError('NOT_PARTICIPANT', 403, 'removed'))

    const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })
    act(() => {
      socket.connected = true
      socket.emit('connect')
    })

    await waitFor(() => expect(result.current.conversationAccess).toBe('revoked'))
    expect(mocks.navigate).toHaveBeenCalled()
    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.messages(group.id))).toBeUndefined()
    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.liveMessages(group.id))).toBeUndefined()
    expect(queryClient.getQueryData(queryKeys.chat.groupMembers(group.id))).toBeUndefined()
    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.conversations)).toEqual([])

    act(() => {
      socket.emit('message:new', { id: 'late-message', conversationId: group.id, body: 'secret' })
    })
    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.liveMessages(group.id))).toBeUndefined()
  })

  it('refreshes group metadata and members before allowing the conversation', async () => {
    queryClient.setQueryData(queryKeys.chat.conversation(group.id), { ...group, title: 'Stale' })
    queryClient.setQueryData(queryKeys.chat.groupMembers(group.id), [{ userId: 'stale' }])
    mocks.getConversation.mockResolvedValue(group)
    mocks.getMembers.mockResolvedValue([{ userId: 'viewer', role: 'MEMBER' }])

    const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })
    act(() => {
      socket.connected = true
      socket.emit('connect')
    })

    await waitFor(() => expect(result.current.conversationAccess).toBe('allowed'))
    expect(queryClient.getQueryData(queryKeys.chat.conversation(group.id))).toEqual(group)
    expect(queryClient.getQueryData(queryKeys.chat.groupMembers(group.id))).toEqual([
      { userId: 'viewer', role: 'MEMBER' },
    ])
    expect(mocks.navigate).not.toHaveBeenCalled()
  })

  it('keeps cached data hidden on a transient failure and permits retry', async () => {
    queryClient.setQueryData(CHAT_QUERY_KEYS.messages(group.id), {
      pages: [{ items: [{ id: 'old-message' }], hasMore: false }],
      pageParams: [undefined],
    })
    mocks.getConversation.mockRejectedValueOnce(new Error('network')).mockResolvedValue(group)
    mocks.getMembers.mockResolvedValue([{ userId: 'viewer' }])

    const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })
    act(() => {
      socket.connected = true
      socket.emit('connect')
    })
    await waitFor(() => expect(result.current.conversationAccess).toBe('retryable-error'))
    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.messages(group.id))).toBeDefined()
    expect(mocks.navigate).not.toHaveBeenCalled()

    act(() => result.current.retryConversationAccess())
    await waitFor(() => expect(result.current.conversationAccess).toBe('allowed'))
    expect(mocks.getConversation).toHaveBeenCalledTimes(2)
  })

  it('does not restore a stale verification response after access was revoked', async () => {
    let resolveFirst!: (value: typeof group) => void
    const firstResponse = new Promise<typeof group>((resolve) => {
      resolveFirst = resolve
    })
    mocks.getConversation
      .mockImplementationOnce(() => firstResponse)
      .mockRejectedValueOnce(new ApiError('NOT_PARTICIPANT', 403, 'removed'))
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [group])

    const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })
    act(() => {
      socket.connected = true
      socket.emit('connect')
    })
    await waitFor(() => expect(mocks.getConversation).toHaveBeenCalledTimes(1))
    act(() => {
      socket.connected = false
      socket.emit('disconnect')
      socket.connected = true
      socket.emit('connect')
      socket.emit('ready')
    })
    await waitFor(() => expect(result.current.conversationAccess).toBe('revoked'))

    await act(async () => {
      resolveFirst(group)
      await firstResponse
    })
    expect(queryClient.getQueryData(queryKeys.chat.conversation(group.id))).toBeUndefined()
    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.conversations)).toEqual([])
  })

  it('allows switching between friends instantly from cache without blocking network verify', async () => {
    const friend1 = { id: 'friend-1', kind: 'DIRECT', isGroup: false }
    const friend2 = { id: 'friend-2', kind: 'DIRECT', isGroup: false }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [friend1, friend2])
    queryClient.setQueryData(CHAT_QUERY_KEYS.messages(friend2.id), {
      pages: [{ items: [{ id: 'm-1' }], hasMore: false }],
      pageParams: [undefined],
    })

    const { result, rerender } = renderHook(
      ({ convId }: { convId: string }) => useChatRealtime(convId),
      { wrapper, initialProps: { convId: friend1.id } },
    )

    expect(result.current.conversationAccess).toBe('allowed')
    expect(mocks.getConversation).not.toHaveBeenCalled()

    // Switch to friend 2
    rerender({ convId: friend2.id })
    expect(result.current.conversationAccess).toBe('allowed')
    expect(mocks.getConversation).not.toHaveBeenCalled()
    await waitFor(() => expect(mocks.fetchMissedMessages).toHaveBeenCalled())
  })

  it('keeps socket listeners bound while switching conversations', () => {
    const friend1 = { id: 'friend-1', kind: 'DIRECT', isGroup: false }
    const friend2 = { id: 'friend-2', kind: 'DIRECT', isGroup: false }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [friend1, friend2])

    const { rerender } = renderHook(({ convId }: { convId: string }) => useChatRealtime(convId), {
      wrapper,
      initialProps: { convId: friend1.id },
    })
    const listenerCount = socket.on.mock.calls.length

    rerender({ convId: friend2.id })

    expect(socket.on).toHaveBeenCalledTimes(listenerCount)
    expect(socket.off).not.toHaveBeenCalled()
  })

  it('deduplicates an in-flight missed-message sync and updates read state locally', async () => {
    const friend1 = {
      id: 'friend-1',
      kind: 'DIRECT',
      isGroup: false,
      unreadCount: 2,
      lastMessageDetail: { id: 'm-1' },
    }
    const friend2 = { id: 'friend-2', kind: 'DIRECT', isGroup: false, unreadCount: 1 }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [friend1, friend2])
    queryClient.setQueryData(CHAT_QUERY_KEYS.messages(friend1.id), {
      pages: [{ items: [{ id: 'm-1' }], hasMore: false }],
      pageParams: [undefined],
    })
    let resolveMissed!: (messages: MessageResponse[]) => void
    mocks.fetchMissedMessages.mockImplementation(
      () => new Promise<MessageResponse[]>((resolve) => (resolveMissed = resolve)),
    )

    const { rerender } = renderHook(({ convId }: { convId: string }) => useChatRealtime(convId), {
      wrapper,
      initialProps: { convId: friend1.id },
    })
    await waitFor(() => expect(mocks.fetchMissedMessages).toHaveBeenCalledTimes(1))

    rerender({ convId: friend2.id })
    rerender({ convId: friend1.id })
    expect(mocks.fetchMissedMessages).toHaveBeenCalledTimes(1)

    act(() => {
      socket.emit('read:updated', {
        conversationId: friend1.id,
        userId: 'viewer',
        lastReadMessageId: 'm-1',
        readAt: '2026-11-20T00:00:00.000Z',
      })
    })
    expect(
      queryClient.getQueryData<(typeof friend1)[]>(CHAT_QUERY_KEYS.conversations)?.[0],
    ).toEqual({
      ...friend1,
      unreadCount: 0,
    })

    await act(async () => resolveMissed([]))
  })

  it('does not clear newer unread messages when an older read event arrives', () => {
    const conversation = {
      id: 'friend-1',
      kind: 'DIRECT',
      unreadCount: 2,
      lastMessageDetail: { id: 'new-message' },
    }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [conversation])
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    renderHook(() => useChatRealtime(conversation.id), { wrapper })

    act(() => {
      socket.emit('read:updated', {
        conversationId: conversation.id,
        userId: 'viewer',
        lastReadMessageId: 'old-message',
        readAt: '2026-11-20T00:00:00.000Z',
      })
    })

    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.conversations)).toEqual([conversation])
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('does not count a delayed message as unread after its read event', () => {
    const conversation = {
      id: 'friend-1',
      kind: 'DIRECT',
      unreadCount: 0,
      lastMessageDetail: { id: 'previous-message' },
    }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [conversation])
    renderHook(() => useChatRealtime(conversation.id), { wrapper })

    act(() => {
      socket.emit('read:updated', {
        conversationId: conversation.id,
        userId: 'viewer',
        lastReadMessageId: 'new-message',
        readAt: '2026-11-20T00:00:01.000Z',
      })
      socket.emit('message:new', {
        id: 'new-message',
        conversationId: conversation.id,
        senderId: 'friend',
        kind: 'TEXT',
        body: 'Already read',
        createdAt: '2026-11-20T00:00:00.000Z',
      })
    })

    expect(
      queryClient.getQueryData<(typeof conversation)[]>(CHAT_QUERY_KEYS.conversations)?.[0]
        .unreadCount,
    ).toBe(0)
  })

  it('counts a newer unread message locally after an older read event', () => {
    const conversation = { id: 'friend-1', kind: 'DIRECT', unreadCount: 0 }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [conversation])
    renderHook(() => useChatRealtime(conversation.id), { wrapper })
    act(() => {
      socket.emit('read:updated', {
        conversationId: conversation.id,
        userId: 'viewer',
        lastReadMessageId: 'old-cursor-unique',
        readAt: '2026-11-20T00:00:00.000Z',
      })
    })
    act(() => {
      socket.emit('message:new', {
        id: 'new-message-after-read-unique',
        conversationId: conversation.id,
        senderId: 'friend',
        kind: 'TEXT',
        body: 'New',
        createdAt: '2026-11-20T00:00:01.000Z',
      })
    })
    expect(
      queryClient.getQueryData<(typeof conversation)[]>(CHAT_QUERY_KEYS.conversations)?.[0]
        .unreadCount,
    ).toBe(1)
  })

  it('does not count a late message that predates the read cursor', () => {
    const conversation = { id: 'late-1', kind: 'DIRECT', unreadCount: 0 }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [conversation])
    renderHook(() => useChatRealtime(conversation.id), { wrapper })

    act(() =>
      socket.emit('read:updated', {
        conversationId: conversation.id,
        userId: 'viewer',
        lastReadMessageId: 'late-cursor-m2',
        readAt: '2026-11-20T00:01:00.000Z',
      }),
    )
    act(() =>
      socket.emit('message:new', {
        id: 'late-message-unique',
        conversationId: conversation.id,
        senderId: 'friend',
        kind: 'TEXT',
        body: 'Late',
        createdAt: '2026-11-20T00:00:30.000Z',
      }),
    )
    expect(
      queryClient.getQueryData<(typeof conversation)[]>(CHAT_QUERY_KEYS.conversations)?.[0]
        .unreadCount,
    ).toBe(0)
  })

  it('does not move the read cursor backwards on an older event', () => {
    const conversation = { id: 'late-2', kind: 'DIRECT', unreadCount: 0 }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [conversation])
    renderHook(() => useChatRealtime(conversation.id), { wrapper })

    act(() =>
      socket.emit('read:updated', {
        conversationId: conversation.id,
        userId: 'viewer',
        lastReadMessageId: 'new-cursor',
        readAt: '2026-11-20T00:02:00.000Z',
      }),
    )
    act(() =>
      socket.emit('read:updated', {
        conversationId: conversation.id,
        userId: 'viewer',
        lastReadMessageId: 'old-cursor',
        readAt: '2026-11-20T00:01:00.000Z',
      }),
    )
    act(() =>
      socket.emit('message:new', {
        id: 'after-new-cursor-unique',
        conversationId: conversation.id,
        senderId: 'friend',
        kind: 'TEXT',
        body: 'Already read',
        createdAt: '2026-11-20T00:01:30.000Z',
      }),
    )
    expect(
      queryClient.getQueryData<(typeof conversation)[]>(CHAT_QUERY_KEYS.conversations)?.[0]
        .unreadCount,
    ).toBe(0)
  })

  it('classifies a late message by the cursor message position, not the read wall-clock', () => {
    const conversation = {
      id: 'late-3',
      kind: 'DIRECT',
      unreadCount: 0,
      lastMessageDetail: {
        id: 'cursor-message',
        conversationId: 'late-3',
        senderId: 'friend',
        kind: 'TEXT',
        body: 'Cursor',
        createdAt: '2026-11-20T00:01:00.000Z',
      },
    }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [conversation])
    renderHook(() => useChatRealtime(conversation.id), { wrapper })

    act(() =>
      socket.emit('read:updated', {
        conversationId: conversation.id,
        userId: 'viewer',
        lastReadMessageId: 'cursor-message',
        readAt: '2026-11-20T00:02:00.000Z',
      }),
    )
    const unreadCount = () =>
      queryClient.getQueryData<(typeof conversation)[]>(CHAT_QUERY_KEYS.conversations)?.[0]
        .unreadCount
    // Trước vị trí con trỏ trên timeline → đã đọc, dù đến trễ.
    act(() =>
      socket.emit('message:new', {
        id: 'late-before-cursor-unique',
        conversationId: conversation.id,
        senderId: 'friend',
        kind: 'TEXT',
        body: 'Old',
        createdAt: '2026-11-20T00:00:30.000Z',
      }),
    )
    expect(unreadCount()).toBe(0)
    // Sau vị trí con trỏ nhưng được tạo trước thời điểm mark-read (00:02:00)
    // → CHƯA đọc, phải đếm.
    act(() =>
      socket.emit('message:new', {
        id: 'late-after-cursor-unique',
        conversationId: conversation.id,
        senderId: 'friend',
        kind: 'TEXT',
        body: 'New',
        createdAt: '2026-11-20T00:01:30.000Z',
      }),
    )
    expect(unreadCount()).toBe(1)
  })

  it('does not regress the cursor when a backward mark-read event carries a newer timestamp', () => {
    const conversation = { id: 'late-4', kind: 'DIRECT', unreadCount: 0 }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [conversation])
    queryClient.setQueryData(CHAT_QUERY_KEYS.messages(conversation.id), {
      pages: [
        {
          items: [
            {
              id: 'm-old',
              conversationId: conversation.id,
              senderId: 'friend',
              kind: 'TEXT',
              body: 'old',
              createdAt: '2026-11-20T00:00:10.000Z',
            },
            {
              id: 'm-new',
              conversationId: conversation.id,
              senderId: 'friend',
              kind: 'TEXT',
              body: 'new',
              createdAt: '2026-11-20T00:01:00.000Z',
            },
          ],
          hasMore: false,
        },
      ],
      pageParams: [{}],
    })
    renderHook(() => useChatRealtime(conversation.id), { wrapper })

    act(() =>
      socket.emit('read:updated', {
        conversationId: conversation.id,
        userId: 'viewer',
        lastReadMessageId: 'm-new',
        readAt: '2026-11-20T00:02:00.000Z',
      }),
    )
    // Scroll ngược: mark-read chuỗi cũ — server no-op nhưng vẫn emit event với
    // readAt MỚI HƠN; cursor không được lùi về m-old.
    act(() =>
      socket.emit('read:updated', {
        conversationId: conversation.id,
        userId: 'viewer',
        lastReadMessageId: 'm-old',
        readAt: '2026-11-20T00:03:00.000Z',
      }),
    )
    // Tin nằm giữa hai cursor, đã được đọc — không được đếm lại vì cursor lùi.
    act(() =>
      socket.emit('message:new', {
        id: 'm-late-between-cursors',
        conversationId: conversation.id,
        senderId: 'friend',
        kind: 'TEXT',
        body: 'Late',
        createdAt: '2026-11-20T00:00:30.000Z',
      }),
    )
    expect(
      queryClient.getQueryData<(typeof conversation)[]>(CHAT_QUERY_KEYS.conversations)?.[0]
        .unreadCount,
    ).toBe(0)
  })

  it('does not reuse a read cursor across conversations or sessions', () => {
    const first = { id: 'first', kind: 'DIRECT', unreadCount: 0 }
    const second = { id: 'second', kind: 'DIRECT', unreadCount: 0 }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [first, second])
    const { rerender } = renderHook(({ id }: { id: string }) => useChatRealtime(id), {
      wrapper,
      initialProps: { id: first.id },
    })
    act(() =>
      socket.emit('read:updated', {
        conversationId: first.id,
        userId: 'viewer',
        lastReadMessageId: 'cursor-first-unique',
        readAt: '2026-11-20T00:00:00.000Z',
      }),
    )
    rerender({ id: second.id })
    act(() =>
      socket.emit('message:new', {
        id: 'cursor-cross-conv-unique',
        conversationId: second.id,
        senderId: 'friend',
        kind: 'TEXT',
        body: 'New',
        createdAt: '2026-11-20T00:00:01.000Z',
      }),
    )
    const unread = (index: number) =>
      queryClient.getQueryData<(typeof first)[]>(CHAT_QUERY_KEYS.conversations)?.[index].unreadCount
    expect(unread(0)).toBe(0)
    expect(unread(1)).toBe(1)

    useAuthStore.getState().setAccessToken('new-session')
    act(() =>
      socket.emit('message:new', {
        id: 'cursor-after-session-unique',
        conversationId: first.id,
        senderId: 'friend',
        kind: 'TEXT',
        body: 'New',
        createdAt: '2026-11-20T00:00:01.000Z',
      }),
    )
    expect(unread(0)).toBe(1)
  })

  it('does not restore revoked content when a stale edit event arrives', () => {
    const revoked = {
      id: 'm-1',
      conversationId: 'friend-1',
      body: null,
      deletedAt: '2026-11-20T00:00:00.000Z',
    }
    const reply = {
      id: 'm-2',
      conversationId: 'friend-1',
      replyTarget: { id: 'm-1', body: null, deletedAt: revoked.deletedAt },
    }
    queryClient.setQueryData(CHAT_QUERY_KEYS.messages('friend-1'), {
      pages: [{ items: [revoked, reply], hasMore: false }],
      pageParams: [undefined],
    })
    queryClient.setQueryData(CHAT_QUERY_KEYS.liveMessages('friend-1'), [revoked, reply])
    renderHook(() => useChatRealtime('friend-1'), { wrapper })

    act(() => {
      socket.emit('message:updated', {
        id: 'm-1',
        conversationId: 'friend-1',
        body: 'sensitive stale content',
        editedAt: '2026-11-19T00:00:00.000Z',
      })
    })

    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.liveMessages('friend-1'))).toEqual([
      revoked,
      reply,
    ])
    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.messages('friend-1'))).toEqual({
      pages: [{ items: [revoked, reply], hasMore: false }],
      pageParams: [undefined],
    })
  })

  it('removes cached reply preview URLs when the target is revoked', () => {
    const target = {
      id: 'target-1',
      conversationId: 'friend-1',
      senderId: 'friend',
      kind: 'IMAGE',
      body: null,
      deletedAt: null,
      attachments: [{ id: 'a1', previewUrl: 'https://r2/secret-image' }],
    }
    const quote = {
      id: 'reply-1',
      conversationId: 'friend-1',
      senderId: 'viewer',
      replyToId: 'target-1',
      replyTarget: {
        id: 'target-1',
        body: null,
        deletedAt: null,
        storyPreview: null,
        previewAttachment: { id: 'a1', previewUrl: 'https://r2/secret-image' },
      },
    }
    queryClient.setQueryData(CHAT_QUERY_KEYS.messages('friend-1'), {
      pages: [{ items: [target, quote], hasMore: false }],
      pageParams: [undefined],
    })
    queryClient.setQueryData(CHAT_QUERY_KEYS.liveMessages('friend-1'), [target, quote])
    queryClient.setQueryData(CHAT_QUERY_KEYS.replyTarget('friend-1', 'target-1'), quote.replyTarget)
    renderHook(() => useChatRealtime('friend-1'), { wrapper })

    act(() =>
      socket.emit('message:revoked', {
        id: 'target-1',
        conversationId: 'friend-1',
        deletedAt: '2026-11-20T00:00:00.000Z',
      }),
    )

    const data = JSON.stringify([
      queryClient.getQueryData(CHAT_QUERY_KEYS.messages('friend-1')),
      queryClient.getQueryData(CHAT_QUERY_KEYS.liveMessages('friend-1')),
      queryClient.getQueryData(CHAT_QUERY_KEYS.replyTarget('friend-1', 'target-1')),
    ])
    expect(data).not.toContain('https://r2/secret-image')
    expect(data).not.toContain('previewAttachment')
  })

  it('purges stale message cache when switching to a group with an epoch mismatch', async () => {
    const groupGen1 = { id: 'group-epoch', kind: 'GROUP', joinGeneration: 'gen-1' }
    const staleGroup = { id: 'group-epoch', kind: 'GROUP', joinGeneration: 'gen-2' }
    mocks.getConversation.mockResolvedValueOnce(groupGen1).mockResolvedValueOnce(staleGroup)
    mocks.getMembers.mockResolvedValue([])

    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [groupGen1])
    queryClient.setQueryData(CHAT_QUERY_KEYS.messages('group-epoch'), {
      pages: [{ items: [{ id: 'old-epoch-msg' }], hasMore: false }],
      pageParams: [undefined],
    })

    const { result, rerender } = renderHook(
      ({ convId }: { convId: string }) => useChatRealtime(convId),
      { wrapper, initialProps: { convId: 'group-epoch' } },
    )

    // First mount verifies gen-1
    await waitFor(() => expect(result.current.conversationAccess).toBe('allowed'))

    // Now server inbox updates with gen-2 (user was kicked and re-added)
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [staleGroup])
    queryClient.setQueryData(CHAT_QUERY_KEYS.messages('group-epoch'), {
      pages: [{ items: [{ id: 'old-epoch-msg' }], hasMore: false }],
      pageParams: [undefined],
    })

    // Switch away and back
    rerender({ convId: 'other-conv' })
    rerender({ convId: 'group-epoch' })

    // Old cache should be purged immediately upon detecting epoch mismatch
    expect(queryClient.getQueryData(CHAT_QUERY_KEYS.messages('group-epoch'))).toBeUndefined()
  })
})

describe('useChatRealtime group typing', () => {
  it('keeps other members typing when one member sends a message', () => {
    const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })

    act(() => {
      socket.emit('typing', { conversationId: group.id, userId: 'member-a', isTyping: true })
      socket.emit('typing', { conversationId: group.id, userId: 'member-b', isTyping: true })
    })
    expect(result.current.typingUserIds).toEqual(['member-a', 'member-b'])

    act(() => {
      socket.emit('message:new', {
        id: 'message-a',
        conversationId: group.id,
        senderId: 'member-a',
        kind: 'TEXT',
        body: 'Sent',
        replyToId: null,
        createdAt: '2026-11-17T12:00:00.000Z',
        editedAt: null,
        deletedAt: null,
      })
    })

    expect(result.current.typingUserIds).toEqual(['member-b'])
  })

  it('removes only a departed member and clears all typing after disconnect', () => {
    const { result } = renderHook(() => useChatRealtime(group.id), { wrapper })

    act(() => {
      socket.emit('typing', { conversationId: group.id, userId: 'member-a', isTyping: true })
      socket.emit('typing', { conversationId: group.id, userId: 'member-b', isTyping: true })
      socket.emit('member:removed', { conversationId: group.id, userId: 'member-a' })
    })
    expect(result.current.typingUserIds).toEqual(['member-b'])

    act(() => socket.emit('disconnect'))
    expect(result.current.typingUserIds).toEqual([])
  })
})

describe('useChatRealtime unread badge', () => {
  it('does not double-count unread when the socket redelivers a known message', () => {
    const friend = { id: 'friend-1', kind: 'DIRECT', isGroup: false, unreadCount: 0 }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [friend])
    queryClient.setQueryData(CHAT_QUERY_KEYS.liveMessages(friend.id), [])

    renderHook(() => useChatRealtime(friend.id), { wrapper })

    const incoming = {
      id: 'unread-echo-1',
      conversationId: friend.id,
      senderId: 'member-a',
      kind: 'TEXT',
      body: 'hello',
      replyToId: null,
      createdAt: '2026-11-17T12:00:00.000Z',
      editedAt: null,
      deletedAt: null,
    }
    const unreadNow = () =>
      queryClient.getQueryData<(typeof friend)[]>(CHAT_QUERY_KEYS.conversations)?.[0].unreadCount

    act(() => {
      socket.emit('message:new', incoming)
    })
    expect(unreadNow()).toBe(1)

    // Replay (echo/reconnect) — badge không được đếm đôi.
    act(() => {
      socket.emit('message:new', incoming)
    })
    expect(unreadNow()).toBe(1)
  })

  it('does not double-count unread on replay for a conversation without message cache', () => {
    const active = { id: 'friend-active', kind: 'DIRECT', isGroup: false, unreadCount: 0 }
    const friend = { id: 'friend-2', kind: 'DIRECT', isGroup: false, unreadCount: 0 }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [active, friend])

    renderHook(() => useChatRealtime(active.id), { wrapper })

    const incoming = {
      id: 'unread-echo-2',
      conversationId: friend.id,
      senderId: 'member-a',
      kind: 'TEXT',
      body: 'hello',
      replyToId: null,
      createdAt: '2026-11-17T12:00:00.000Z',
      editedAt: null,
      deletedAt: null,
    }
    const unreadNow = () =>
      queryClient.getQueryData<(typeof friend)[]>(CHAT_QUERY_KEYS.conversations)?.[1].unreadCount

    act(() => {
      socket.emit('message:new', incoming)
    })
    // Replay khi hội thoại không active và không có message cache — vẫn không đếm đôi.
    act(() => {
      socket.emit('message:new', incoming)
    })
    expect(unreadNow()).toBe(1)
  })
})

it.each(['pending', 'resolved'])(
  'keeps socket preview and unread when an older inbox retryer is %s',
  async (phase) => {
    const conversation = {
      id: `inbox-race-${phase}`,
      kind: 'DIRECT',
      unreadCount: 0,
      lastMessageAt: '2026-01-01T00:00:00Z',
      lastMessagePreview: 'old',
    }
    queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [conversation])
    const pending = deferred<(typeof conversation)[]>()
    let signal!: AbortSignal
    const observer = new QueryObserver(queryClient, {
      queryKey: CHAT_QUERY_KEYS.conversations,
      queryFn: ({ signal: value }) => {
        signal = value
        return pending.promise
      },
      staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    try {
      renderHook(() => useChatRealtime(null), { wrapper })
      const request = observer.refetch()
      await waitFor(() => expect(signal).toBeDefined())
      if (phase === 'resolved') {
        pending.resolve([conversation])
        await Promise.resolve()
        expect(queryClient.isFetching({ queryKey: CHAT_QUERY_KEYS.conversations })).toBe(1)
      }
      act(() =>
        socket.emit('message:new', {
          id: `inbox-race-new-${phase}`,
          conversationId: conversation.id,
          senderId: 'friend',
          kind: 'TEXT',
          body: 'new preview',
          createdAt: '2026-01-02T00:00:00Z',
        }),
      )
      expect(signal.aborted).toBe(phase === 'pending')
      await act(async () => {
        if (phase === 'pending') pending.resolve([conversation])
        await pending.promise
        await request
      })
      await waitFor(() =>
        expect(
          queryClient.getQueryData<(typeof conversation)[]>(CHAT_QUERY_KEYS.conversations)?.[0],
        ).toMatchObject({
          lastMessagePreview: 'new preview',
          lastMessageAt: '2026-01-02T00:00:00Z',
          unreadCount: 1,
        }),
      )
      expect(queryClient.getQueryState(CHAT_QUERY_KEYS.conversations)?.status).toBe('success')
    } finally {
      unsubscribe()
    }
  },
)

it('preserves event order and concurrent manual writes while waiting for an inbox cancellation', async () => {
  const conversation = {
    id: 'fifo',
    kind: 'DIRECT',
    unreadCount: 2,
    lastMessagePreview: 'old',
    lastMessageAt: '2026-01-01T00:00:00Z',
  }
  const other = { ...conversation, id: 'other', lastMessagePreview: 'other old' }
  queryClient.setQueryData(CHAT_QUERY_KEYS.conversations, [conversation, other])
  const pending = deferred<(typeof conversation)[]>()
  const observer = new QueryObserver(queryClient, {
    queryKey: CHAT_QUERY_KEYS.conversations,
    queryFn: () => pending.promise,
    staleTime: Infinity,
  })
  const unsubscribe = observer.subscribe(() => {})
  try {
    renderHook(() => useChatRealtime(null), { wrapper })
    const request = observer.refetch()
    const message = (id: string, body: string, createdAt: string) => ({
      id,
      conversationId: conversation.id,
      senderId: 'friend',
      kind: 'TEXT',
      body,
      createdAt,
    })
    act(() => socket.emit('message:new', message('fifo-1', 'first', '2026-01-02T00:00:00Z')))
    queryClient.setQueryData<(typeof conversation)[]>(CHAT_QUERY_KEYS.conversations, (old) =>
      old?.map((item) =>
        item.id === 'other' ? { ...item, lastMessagePreview: 'other fresh' } : item,
      ),
    )
    const acknowledgement = applyConfirmedRead(queryClient, conversation.id, 'fifo-1')
    act(() => socket.emit('message:new', message('fifo-2', 'second', '2026-01-03T00:00:00Z')))
    await act(async () => {
      pending.resolve([conversation, other])
      await acknowledgement
      await request
    })
    expect(
      queryClient.getQueryData<(typeof conversation)[]>(CHAT_QUERY_KEYS.conversations),
    ).toEqual([
      expect.objectContaining({ id: 'fifo', unreadCount: 1, lastMessagePreview: 'second' }),
      expect.objectContaining({ id: 'other', lastMessagePreview: 'other fresh' }),
    ])
  } finally {
    unsubscribe()
  }
})
