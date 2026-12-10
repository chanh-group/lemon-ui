// @vitest-environment happy-dom
import {
  QueryClient,
  QueryClientProvider,
  skipToken,
  useQuery,
  type InfiniteData,
} from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import { type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/infrastructure/api/errors'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { queryKeys } from '@/infrastructure/query/keys'
import { useDeleteMessageForMeMutation } from '@/features/messaging/hooks/useMessages'
import type {
  MessageResponse,
  MessageTimelineResponse,
} from '@/features/messaging/types/message.types'
import { CallCard } from '../components/CallCard'
import { GroupCallProvider } from '../context/GroupCallContext'
import { deferred, groupSnapshot, ids } from '../testing/groupFixtures'
import { refreshGroupCallCard } from './groupTimeline'

const mocks = vi.hoisted(() => ({
  window: vi.fn(),
  deleteForMe: vi.fn(),
  listeners: new Map<string, Set<(event: unknown) => void>>(),
}))
vi.mock('../api/group-call.api', () => ({ groupCallApi: { sync: vi.fn() } }))
vi.mock('@/lib/socket', () => ({
  isChatSocketReady: () => false,
  getChatSocket: () => ({
    on: (name: string, handler: (event: unknown) => void) => {
      const handlers = mocks.listeners.get(name) ?? new Set()
      handlers.add(handler)
      mocks.listeners.set(name, handlers)
    },
    off: (name: string, handler: (event: unknown) => void) =>
      mocks.listeners.get(name)?.delete(handler),
  }),
}))
vi.mock('@/features/messaging/api/message.api', () => ({
  getMessageWindow: mocks.window,
  deleteMessageForMe: mocks.deleteForMe,
}))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ status: 'authenticated', user: { id: ids.me } }),
}))
vi.mock('../context/CallContext', () => ({ useCall: () => ({ startCall: vi.fn() }) }))
vi.mock('@/components/common/UserAvatar', () => ({ UserAvatar: () => null }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))

const card: MessageResponse = {
  id: ids.message,
  conversationId: ids.conversation,
  senderId: ids.host,
  kind: 'CALL',
  body: null,
  replyToId: null,
  createdAt: '2026-12-08T10:00:00.000Z',
  editedAt: null,
  deletedAt: null,
  call: groupSnapshot(),
}
const timelineKey = queryKeys.chat.messages(ids.conversation)
const liveKey = queryKeys.chat.liveMessages(ids.conversation)
let client: QueryClient
const items = () =>
  client
    .getQueryData<InfiniteData<MessageTimelineResponse>>(timelineKey)
    ?.pages.flatMap((page) => page.items) ?? []
const live = () => client.getQueryData<MessageResponse[]>(liveKey) ?? []
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
function seed(messages: MessageResponse[] = [card]) {
  client.setQueryData(timelineKey, {
    pages: [{ items: messages, hasMore: false }],
    pageParams: [{}],
  })
  client.setQueryData(liveKey, messages)
}
function Cards() {
  const timeline = useQuery<InfiniteData<MessageTimelineResponse>>({
    queryKey: timelineKey,
    queryFn: skipToken,
    enabled: false,
  })
  const realtime = useQuery<MessageResponse[]>({
    queryKey: liveKey,
    queryFn: skipToken,
    enabled: false,
  })
  const deletion = useDeleteMessageForMeMutation(ids.conversation)
  const messages = new Map(
    [...(timeline.data?.pages.flatMap((page) => page.items) ?? []), ...(realtime.data ?? [])].map(
      (message) => [message.id, message],
    ),
  )
  return (
    <>
      <button onClick={() => deletion.mutate(card.id)}>Delete for me</button>
      {[...messages.values()].map((message) => (
        <CallCard
          key={message.id}
          message={{
            id: message.id,
            kind: 'call',
            fromMe: false,
            time: '10:00',
            call: message.call,
          }}
          conversationId={ids.conversation}
          currentUserId={ids.me}
          peerName="Group"
        />
      ))}
    </>
  )
}
beforeEach(() => {
  vi.resetAllMocks()
  mocks.listeners.clear()
  useAuthStore.getState().setAccessToken('test-session')
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  seed()
})
afterEach(() => {
  cleanup()
  client.clear()
  useAuthStore.getState().markAnonymous()
})

describe('group call card refresh', () => {
  it('does not restore a hidden card or fetch it again when a newer timeline event was queued', async () => {
    const first = deferred<{ items: MessageResponse[] }>()
    mocks.window.mockReturnValueOnce(first.promise)
    mocks.deleteForMe.mockResolvedValueOnce(undefined)
    const { container } = render(
      <GroupCallProvider>
        <Cards />
      </GroupCallProvider>,
      { wrapper },
    )
    const event = {
      kind: 'GROUP',
      callId: ids.call,
      conversationId: ids.conversation,
      placeholderMessageId: ids.message,
    }
    act(() => {
      mocks.listeners.get('call:timeline-updated')?.forEach((handler) => {
        handler(event)
        handler(event)
      })
    })
    expect(mocks.window).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Delete for me' }))
    await waitFor(() => {
      expect(items()).toEqual([])
      expect(live()).toEqual([])
    })
    await act(async () => first.resolve({ items: [card] }))
    expect(items()).toEqual([])
    expect(live()).toEqual([])
    expect(container.querySelector(`[data-message-id="${card.id}"]`)).toBeNull()
    expect(mocks.window).toHaveBeenCalledTimes(1)
  })

  it('reads again after a newer timeline event and renders the final completed card without Join', async () => {
    const first = deferred<{ items: MessageResponse[] }>()
    const second = deferred<{ items: MessageResponse[] }>()
    mocks.window.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    render(
      <GroupCallProvider>
        <Cards />
      </GroupCallProvider>,
      { wrapper },
    )
    const event = {
      kind: 'GROUP',
      callId: ids.call,
      conversationId: ids.conversation,
      placeholderMessageId: ids.message,
    }
    const emit = (name: string) => mocks.listeners.get(name)?.forEach((handler) => handler(event))
    act(() => emit('call:timeline-updated'))
    expect(mocks.window).toHaveBeenCalledTimes(1)
    act(() => {
      emit('call:ended')
      emit('call:timeline-updated')
    })
    expect(mocks.window).toHaveBeenCalledTimes(1)
    await act(async () =>
      first.resolve({ items: [{ ...card, call: groupSnapshot({ status: 'GROUP_ACTIVE' }) }] }),
    )
    await waitFor(() => expect(mocks.window).toHaveBeenCalledTimes(2))
    const completed = groupSnapshot({ status: 'COMPLETED' })
    await act(async () => second.resolve({ items: [{ ...card, call: completed }] }))
    await waitFor(() => expect(items()[0].call?.status).toBe('COMPLETED'))
    expect(live()[0].call?.status).toBe('COMPLETED')
    expect(screen.queryByRole('button', { name: 'groupCall.join' })).toBeNull()
    expect(screen.getByText('groupCall.ended')).toBeDefined()
    expect(mocks.window).toHaveBeenCalledTimes(2)
  })

  it('keeps a successfully hidden card out of both caches and the rendered cards after an old read', async () => {
    const request = deferred<{ items: MessageResponse[] }>()
    mocks.window.mockReturnValueOnce(request.promise)
    mocks.deleteForMe.mockResolvedValueOnce(undefined)
    const { container } = render(<Cards />, { wrapper })
    expect(container.querySelector(`[data-message-id="${card.id}"]`)).not.toBeNull()
    const refresh = refreshGroupCallCard(client, ids.conversation, card.id)
    fireEvent.click(screen.getByRole('button', { name: 'Delete for me' }))
    await waitFor(() => {
      expect(items()).toEqual([])
      expect(live()).toEqual([])
      expect(container.querySelector(`[data-message-id="${card.id}"]`)).toBeNull()
    })
    await act(async () => {
      request.resolve({ items: [card] })
      await refresh
    })
    expect(items()).toEqual([])
    expect(live()).toEqual([])
    expect(container.querySelector(`[data-message-id="${card.id}"]`)).toBeNull()
  })

  it('still inserts a new card that was never cached', async () => {
    mocks.deleteForMe.mockResolvedValueOnce(undefined)
    const deletion = renderHook(() => useDeleteMessageForMeMutation(ids.conversation), { wrapper })
    await act(async () => deletion.result.current.mutateAsync(card.id))
    const fresh = { ...card, id: 'new-card' }
    mocks.window.mockResolvedValueOnce({ items: [fresh] })
    await refreshGroupCallCard(client, ids.conversation, fresh.id)
    expect(items()).toEqual([])
    expect(live()).toEqual([fresh])
  })

  it('blocks old reads after a timeout is reconciled as a successful hide, including an initially uncached card', async () => {
    seed([])
    const request = deferred<{ items: MessageResponse[] }>()
    mocks.window
      .mockReturnValueOnce(request.promise)
      .mockRejectedValueOnce(new ApiError('MESSAGE_NOT_FOUND', 404, 'hidden'))
    mocks.deleteForMe.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 0, 'timeout'))
    const refresh = refreshGroupCallCard(client, ids.conversation, card.id)
    const deletion = renderHook(() => useDeleteMessageForMeMutation(ids.conversation), { wrapper })
    await act(async () => deletion.result.current.mutateAsync(card.id))
    request.resolve({ items: [card] })
    await refresh
    expect(items()).toEqual([])
    expect(live()).toEqual([])
    // Further call events must not start another request for the hidden card.
    await refreshGroupCallCard(client, ids.conversation, card.id)
    expect(mocks.window).toHaveBeenCalledTimes(2)
  })

  it('updates only call details while preserving newer reactions and text in either cache', async () => {
    const request = deferred<{ items: MessageResponse[] }>()
    mocks.window.mockReturnValueOnce(request.promise)
    const refresh = refreshGroupCallCard(client, ids.conversation, card.id)
    const newer = {
      ...card,
      body: 'Newer text',
      reactions: [{ emoji: 'like', count: 1, userIds: [ids.me] }],
    }
    seed([newer])
    const call = groupSnapshot({ status: 'COMPLETED' })
    request.resolve({ items: [{ ...card, call }] })
    await refresh
    expect(items()).toEqual([{ ...newer, call }])
    expect(live()).toEqual(items())
  })

  it('does not suppress a card when delete-for-me fails', async () => {
    const request = deferred<{ items: MessageResponse[] }>()
    mocks.window.mockReturnValueOnce(request.promise)
    mocks.deleteForMe.mockRejectedValueOnce(new ApiError('FORBIDDEN', 403, 'rejected'))
    const refresh = refreshGroupCallCard(client, ids.conversation, card.id)
    const deletion = renderHook(() => useDeleteMessageForMeMutation(ids.conversation), { wrapper })
    act(() => deletion.result.current.mutate(card.id))
    await waitFor(() => expect(deletion.result.current.isError).toBe(true))
    const call = groupSnapshot({ status: 'COMPLETED' })
    request.resolve({ items: [{ ...card, call }] })
    await refresh
    expect(items()[0].call).toEqual(call)
    expect(live()[0].call).toEqual(call)
  })

  it('drops old card responses after a session change', async () => {
    const request = deferred<{ items: MessageResponse[] }>()
    mocks.window.mockReturnValueOnce(request.promise)
    const refresh = refreshGroupCallCard(client, ids.conversation, card.id)
    useAuthStore.getState().setAccessToken('new-session')
    const newer = { ...card, call: groupSnapshot({ status: 'COMPLETED' }) }
    seed([newer])
    request.resolve({ items: [card] })
    await refresh
    expect(items()).toEqual([newer])
    expect(live()).toEqual([newer])
  })

  it('does not hide messages in a new session when an old deletion succeeds late', async () => {
    const deletionRequest = deferred<void>()
    mocks.deleteForMe.mockReturnValueOnce(deletionRequest.promise)
    const deletion = renderHook(() => useDeleteMessageForMeMutation(ids.conversation), { wrapper })
    act(() => deletion.result.current.mutate(card.id))
    await waitFor(() => expect(mocks.deleteForMe).toHaveBeenCalledOnce())
    useAuthStore.getState().setAccessToken('new-session')
    seed()
    await act(async () => deletionRequest.resolve())
    await waitFor(() => expect(deletion.result.current.isSuccess).toBe(true))
    expect(items()).toEqual([card])
    expect(live()).toEqual([card])
    const call = groupSnapshot({ status: 'COMPLETED' })
    mocks.window.mockResolvedValueOnce({ items: [{ ...card, call }] })
    await refreshGroupCallCard(client, ids.conversation, card.id)
    expect(items()[0].call).toEqual(call)
    expect(live()[0].call).toEqual(call)
  })

  it('scopes hidden cards to their query client and session', async () => {
    mocks.deleteForMe.mockResolvedValueOnce(undefined)
    const deletion = renderHook(() => useDeleteMessageForMeMutation(ids.conversation), { wrapper })
    await act(async () => deletion.result.current.mutateAsync(card.id))
    const anotherClient = new QueryClient()
    mocks.window.mockResolvedValue({ items: [card] })
    await refreshGroupCallCard(anotherClient, ids.conversation, card.id)
    expect(anotherClient.getQueryData(liveKey)).toEqual([card])
    anotherClient.clear()
    useAuthStore.getState().setAccessToken('new-session')
    await refreshGroupCallCard(client, ids.conversation, card.id)
    expect(live()).toEqual([card])
  })
})
