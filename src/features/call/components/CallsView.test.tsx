// @vitest-environment happy-dom
import { act, cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { toast } from 'sonner'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { queryKeys } from '@/infrastructure/query/keys'
import en from '@/locales/en.json'
import viLocale from '@/locales/vi.json'
import type { CallListResponse, CallResponse } from '@/features/call/types/call.types'
import { CallsView } from './CallsView'

const startCall = vi.fn()
const toggleSidebar = vi.fn()
const { deleteHistoryEntry, clearHistory, listCalls, useAuthState, useCallHistoryState } =
  vi.hoisted(() => ({
    deleteHistoryEntry: vi.fn().mockResolvedValue(undefined),
    clearHistory: vi.fn().mockResolvedValue(undefined),
    listCalls: vi.fn<() => Promise<CallListResponse>>(),
    useAuthState: {
      current: {
        user: { id: 'viewer' } as { id: string } | null,
        status: 'authenticated' as const,
      },
    },
    useCallHistoryState: {
      useLive: false,
    },
  }))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  useCallHistoryState.useLive = false
  useAuthState.current = { user: { id: 'viewer' }, status: 'authenticated' }
})

vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ ...useAuthState.current, userId: useAuthState.current.user?.id }),
}))
vi.mock('@/features/call/context/CallContext', () => ({ useCall: () => ({ startCall }) }))
vi.mock('@/features/call/api/call.api', () => ({
  callApi: { deleteHistoryEntry, clearHistory, listCalls },
}))
vi.mock('@/features/shell/components/SidebarPanelContext', () => ({
  useSidebarPanel: () => ({ open: true, toggle: toggleSidebar }),
}))
vi.mock('@/features/shell/components/SideNav', () => ({
  SideNav: ({ onToggleSidebar }: { onToggleSidebar: () => void }) => (
    <button onClick={onToggleSidebar}>Toggle panel</button>
  ),
}))
vi.mock('@/components/common/UserAvatar', () => ({
  UserAvatar: ({ name }: { name: string }) => <span>{name}</span>,
}))
vi.mock('@/features/conversation/hooks/useConversations', () => ({
  useConversationsQuery: () => ({ data: [] }),
}))
vi.mock('@/features/call/hooks/useCallHistory', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/call/hooks/useCallHistory')>()
  return {
    ...actual,
    useCallHistory: () => {
      if (useCallHistoryState.useLive) return actual.useCallHistory()
      return {
        calls: [
          {
            id: 'a',
            relationship: { permissions: { startCall: true } },
            conversationId: 'conv-a',
            peerId: 'peer-a',
            name: 'Alice',
            direction: 'outgoing',
            outcome: 'answered',
            kind: 'video',
            startedAt: '2026-11-30T10:00:00Z',
            answeredAt: '2026-11-30T10:00:01Z',
            durationSecs: 3,
          },
          {
            id: 'b',
            relationship: { permissions: { startCall: true } },
            conversationId: 'conv-b',
            peerId: 'peer-b',
            name: 'Bob',
            direction: 'incoming',
            outcome: 'missed',
            kind: 'voice',
            startedAt: '2026-11-30T09:00:00Z',
            answeredAt: null,
            durationSecs: 0,
          },
        ],
        isPending: false,
        isError: false,
        isFetching: false,
        hasNextPage: false,
        userId: 'viewer',
      }
    },
  }
})

async function renderCalls(client = new QueryClient(), language = 'en') {
  const i18n = createInstance()
  await i18n.init({
    lng: language,
    resources: { en: { translation: en }, vi: { translation: viLocale } },
    interpolation: { escapeValue: false },
  })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CallsView />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return i18n.t.bind(i18n)
}

describe('CallsView', () => {
  it('groups calls by peer and day, calls back, and deletes one history entry', async () => {
    await renderCalls()
    fireEvent.click(screen.getAllByText('Alice')[1].closest('button')!)
    expect(screen.getByRole('heading', { name: 'Alice' })).toBeDefined()
    expect(screen.getAllByText('Bob')).toHaveLength(2)
    expect(screen.getByText(/Video call/)).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Call back Alice' }))
    expect(startCall).toHaveBeenCalledWith({
      conversationId: 'conv-a',
      media: 'video',
      peerName: 'Alice',
      peerAvatar: undefined,
    })
    fireEvent.click(screen.getByText('Toggle panel'))
    expect(toggleSidebar).toHaveBeenCalledOnce()
    const deleteLabel = 'Delete from my call history'
    fireEvent.click(screen.getByRole('button', { name: deleteLabel }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))
    await waitFor(() => expect(deleteHistoryEntry.mock.calls[0]?.[0]).toBe('a'))
  })

  it.each([
    ['en', 'Cancel'],
    ['vi', 'Hủy'],
  ])('clears the full history only after confirmation in %s', async (language, cancelLabel) => {
    const client = new QueryClient()
    const historyKey = [...queryKeys.calls.history, 'viewer']
    client.setQueryData(historyKey, { pages: ['first', 'second'] })
    const activeCall = { id: 'active' }
    client.setQueryData(queryKeys.calls.active, activeCall)
    let finishRequest!: () => void
    clearHistory.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishRequest = resolve
        }),
    )
    const t = await renderCalls(client, language)
    const search = screen.getByRole<HTMLInputElement>('textbox', {
      name: t('chat.searchLoadedCalls'),
    })
    const clearLabel = t('chat.clearCallHistory')
    fireEvent.change(search, { target: { value: 'no matching calls' } })
    const openConfirmation = async () => {
      fireEvent.keyDown(screen.getByRole('button', { name: t('chat.moreOptions') }), {
        key: 'Enter',
      })
      fireEvent.click(await screen.findByRole('menuitem', { name: clearLabel }))
      return within(await screen.findByRole('dialog'))
    }
    const cancelledDialog = await openConfirmation()
    fireEvent.click(cancelledDialog.getByRole('button', { name: cancelLabel }))
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: t('chat.calls') })),
    )
    expect(clearHistory).not.toHaveBeenCalled()

    const dialog = await openConfirmation()
    const confirm = dialog.getByRole('button', { name: clearLabel })
    act(() => {
      fireEvent.click(confirm)
      fireEvent.click(confirm)
    })
    await waitFor(() => expect(clearHistory).toHaveBeenCalledExactlyOnceWith())
    expect(
      dialog.getByRole<HTMLButtonElement>('button', { name: t('common.loading') }).disabled,
    ).toBe(true)
    expect(client.getQueryData(historyKey)).toBeDefined()

    finishRequest()
    await waitFor(() => expect(client.getQueryData(historyKey)).toBeUndefined())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(search.value).toBe('')
    expect(client.getQueryData(queryKeys.calls.active)).toEqual(activeCall)
    expect(deleteHistoryEntry).not.toHaveBeenCalled()
  })
})

function makeCallResponse(overrides: Partial<CallResponse> & { id: string }): CallResponse {
  return {
    conversationId: 'conv-alice',
    callerId: 'viewer',
    calleeId: 'peer-alice',
    media: 'VOICE',
    status: 'COMPLETED',
    startedAt: '2026-11-30T10:00:00Z',
    answeredAt: '2026-11-30T10:00:02Z',
    endedAt: '2026-11-30T10:01:02Z',
    durationSecs: 60,
    callee: { id: 'peer-alice', username: 'alice', fullName: 'Alice' },
    caller: { id: 'viewer', username: 'viewer', fullName: 'Viewer' },
    ...overrides,
  }
}

describe('CallsView deletion with live infinite query cache', () => {
  it('keeps the group open when deleting multiple calls consecutively in the same group', async () => {
    useCallHistoryState.useLive = true
    let items = [
      makeCallResponse({ id: 'c1', startedAt: '2026-11-30T10:03:00Z' }),
      makeCallResponse({ id: 'c2', startedAt: '2026-11-30T10:02:00Z' }),
      makeCallResponse({ id: 'c3', startedAt: '2026-11-30T10:01:00Z' }),
    ]
    listCalls.mockImplementation(async () => ({ items, hasMore: false, nextCursor: null }))
    deleteHistoryEntry.mockImplementation(async (id: string) => {
      items = items.filter((item) => item.id !== id)
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const t = await renderCalls(client)

    const aliceButton = (await screen.findByText(/Alice \(3\)/)).closest('button')!
    fireEvent.click(aliceButton)
    expect(await screen.findByText(/3 calls loaded/)).toBeDefined()

    const deleteLabel = t('chat.deleteCallHistoryEntry')
    const trigger = screen.getAllByRole('button', { name: deleteLabel })[0]
    trigger.focus()
    fireEvent.click(trigger)
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: t('chat.cancel') }),
    )
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    expect(deleteHistoryEntry).not.toHaveBeenCalled()

    fireEvent.click(trigger)
    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel })
    act(() => {
      fireEvent.click(confirm)
      fireEvent.click(confirm)
    })
    await waitFor(() => expect(deleteHistoryEntry).toHaveBeenCalledExactlyOnceWith('c1'))
    expect(await screen.findByText(/2 calls loaded/)).toBeDefined()
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Alice' })),
    )

    fireEvent.click(screen.getAllByRole('button', { name: deleteLabel })[0])
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))
    await waitFor(() => expect(deleteHistoryEntry).toHaveBeenCalledWith('c2'))
    expect(await screen.findByText(/1 call loaded/)).toBeDefined()
    expect(screen.getByRole('heading', { name: 'Alice' })).toBeDefined()
  })

  it('closes the group and preserves search filter after deleting the last call when no pages remain', async () => {
    useCallHistoryState.useLive = true
    let items = [
      makeCallResponse({ id: 'c1', startedAt: '2026-11-30T10:03:00Z' }),
      makeCallResponse({
        id: 'b1',
        conversationId: 'conv-bob',
        calleeId: 'peer-bob',
        callee: { id: 'peer-bob', username: 'bob', fullName: 'Bob' },
        startedAt: '2026-11-30T09:00:00Z',
      }),
    ]
    listCalls.mockImplementation(async () => ({ items, hasMore: false, nextCursor: null }))
    deleteHistoryEntry.mockImplementation(async (id: string) => {
      items = items.filter((item) => item.id !== id)
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const t = await renderCalls(client)

    const search = screen.getByRole<HTMLInputElement>('textbox', {
      name: t('chat.searchLoadedCalls'),
    })
    fireEvent.change(search, { target: { value: 'Ali' } })
    const aliceBtn = (await screen.findAllByText('Alice'))[0].closest('button')!
    fireEvent.click(aliceBtn)

    const deleteLabel = t('chat.deleteCallHistoryEntry')
    fireEvent.click(screen.getByRole('button', { name: deleteLabel }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Alice' })).toBeNull())
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: t('chat.calls') })),
    )
    expect(search.value).toBe('Ali')
  })

  it('does not reopen the deleted empty group during a subsequent background refetch', async () => {
    useCallHistoryState.useLive = true
    let items = [makeCallResponse({ id: 'c1', startedAt: '2026-11-30T10:03:00Z' })]
    let resolveRefetch!: (value: CallListResponse) => void
    let delayNextFetch = false
    listCalls.mockImplementation(async () => {
      if (delayNextFetch) {
        return new Promise<CallListResponse>((resolve) => {
          resolveRefetch = resolve
        })
      }
      return { items, hasMore: false, nextCursor: null }
    })
    deleteHistoryEntry.mockImplementation(async (id: string) => {
      items = items.filter((item) => item.id !== id)
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const t = await renderCalls(client)

    fireEvent.click((await screen.findAllByText('Alice'))[0].closest('button')!)
    const deleteLabel = t('chat.deleteCallHistoryEntry')
    fireEvent.click(screen.getByRole('button', { name: deleteLabel }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Alice' })).toBeNull())

    delayNextFetch = true
    const refetchPromise = client.refetchQueries({
      queryKey: [...queryKeys.calls.history, 'viewer'],
    })
    expect(screen.queryByRole('heading', { name: 'Alice' })).toBeNull()
    expect(screen.queryByText(t('chat.noLoadedCallsInGroup'))).toBeNull()

    resolveRefetch({ items: [], hasMore: false, nextCursor: null })
    await refetchPromise
    expect(screen.queryByRole('heading', { name: 'Alice' })).toBeNull()
  })

  it('keeps header and offers Load more when deleting the last loaded call with more pages available', async () => {
    useCallHistoryState.useLive = true
    let page1 = [makeCallResponse({ id: 'c1', startedAt: '2026-11-30T10:03:00Z' })]
    const page2 = [makeCallResponse({ id: 'c4', startedAt: '2026-11-30T08:00:00Z' })]
    listCalls.mockImplementation(async (params?: { cursor?: string }) =>
      params?.cursor === 'cursor-1'
        ? { items: page2, hasMore: false, nextCursor: null }
        : { items: page1, hasMore: true, nextCursor: 'cursor-1' },
    )
    deleteHistoryEntry.mockImplementation(async (id: string) => {
      page1 = page1.filter((item) => item.id !== id)
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const t = await renderCalls(client)

    fireEvent.click((await screen.findAllByText('Alice'))[0].closest('button')!)
    const deleteLabel = t('chat.deleteCallHistoryEntry')
    fireEvent.click(screen.getByRole('button', { name: deleteLabel }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))

    expect(await screen.findByText(t('chat.noLoadedCallsInGroup'))).toBeDefined()
    expect(screen.getByRole('heading', { name: 'Alice' })).toBeDefined()
    const detailSection = screen.getByRole('region', { name: t('chat.callDayDetails') })
    fireEvent.click(within(detailSection).getByRole('button', { name: t('chat.loadMoreCalls') }))

    expect(await within(detailSection).findByText(/1 call loaded/)).toBeDefined()
  })

  it('keeps items on delete failure and allows retry, and keeps group open on sync failure', async () => {
    useCallHistoryState.useLive = true
    let items = [makeCallResponse({ id: 'c1', startedAt: '2026-11-30T10:03:00Z' })]
    let failSync = false
    listCalls.mockImplementation(async () => {
      if (failSync) throw new Error('network error')
      return { items, hasMore: false, nextCursor: null }
    })
    deleteHistoryEntry
      .mockRejectedValueOnce(new Error('delete failed'))
      .mockImplementationOnce(async (id: string) => {
        items = items.filter((item) => item.id !== id)
        failSync = true
      })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const t = await renderCalls(client)

    fireEvent.click((await screen.findAllByText('Alice'))[0].closest('button')!)
    const deleteLabel = t('chat.deleteCallHistoryEntry')
    fireEvent.click(screen.getByRole('button', { name: deleteLabel }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))

    await waitFor(() => expect(deleteHistoryEntry).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('heading', { name: 'Alice', hidden: true })).toBeDefined()
    expect(screen.getByText(/1 call loaded/)).toBeDefined()

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))
    await waitFor(() => expect(deleteHistoryEntry).toHaveBeenCalledTimes(2))
    const detailSection = screen.getByRole('region', { name: t('chat.callDayDetails') })
    expect(await within(detailSection).findByText(t('chat.callsLoadError'))).toBeDefined()
    expect(screen.getByRole('heading', { name: 'Alice' })).toBeDefined()

    failSync = false
    fireEvent.click(within(detailSection).getByRole('button', { name: t('common.retry') }))
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Alice' })).toBeNull())
  })

  it('closes the empty group when an automatic refetch succeeds after an earlier sync error', async () => {
    useCallHistoryState.useLive = true
    let items = [makeCallResponse({ id: 'c1', startedAt: '2026-11-30T10:03:00Z' })]
    let failSync = false
    let hasMore = false
    listCalls.mockImplementation(async () => {
      if (failSync) throw new Error('network error')
      return { items, hasMore, nextCursor: hasMore ? 'cursor-1' : null }
    })
    deleteHistoryEntry.mockImplementationOnce(async (id: string) => {
      items = items.filter((item) => item.id !== id)
      failSync = true
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const t = await renderCalls(client)

    fireEvent.click((await screen.findAllByText('Alice'))[0].closest('button')!)
    const deleteLabel = t('chat.deleteCallHistoryEntry')
    fireEvent.click(screen.getByRole('button', { name: deleteLabel }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const detailSection = screen.getByRole('region', { name: t('chat.callDayDetails') })
    expect(await within(detailSection).findByText(t('chat.callsLoadError'))).toBeDefined()

    // Automatic refetch with hasMore=true keeps the detail view open with Load more
    failSync = false
    hasMore = true
    await client.refetchQueries({ queryKey: [...queryKeys.calls.history, 'viewer'] })
    expect(
      await within(detailSection).findByRole('button', { name: t('chat.loadMoreCalls') }),
    ).toBeDefined()
    expect(screen.getByRole('heading', { name: 'Alice' })).toBeDefined()

    // Subsequent automatic refetch with hasMore=false closes the empty group automatically
    hasMore = false
    await client.refetchQueries({ queryKey: [...queryKeys.calls.history, 'viewer'] })
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Alice' })).toBeNull())
  })

  it('keeps the newly selected group if user switches group before delete resolves', async () => {
    useCallHistoryState.useLive = true
    let items = [
      makeCallResponse({ id: 'a1', startedAt: '2026-11-30T10:03:00Z' }),
      makeCallResponse({
        id: 'b1',
        conversationId: 'conv-bob',
        calleeId: 'peer-bob',
        callee: { id: 'peer-bob', username: 'bob', fullName: 'Bob' },
        startedAt: '2026-11-30T09:00:00Z',
      }),
    ]
    listCalls.mockImplementation(async () => ({ items, hasMore: false, nextCursor: null }))
    let resolveDelete!: () => void
    deleteHistoryEntry.mockImplementationOnce(
      (id: string) =>
        new Promise<void>((resolve) => {
          resolveDelete = () => {
            items = items.filter((item) => item.id !== id)
            resolve()
          }
        }),
    )

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const t = await renderCalls(client)

    fireEvent.click((await screen.findAllByText('Alice'))[0].closest('button')!)
    const deleteLabel = t('chat.deleteCallHistoryEntry')
    fireEvent.click(screen.getByRole('button', { name: deleteLabel }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))
    await waitFor(() => expect(deleteHistoryEntry).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getAllByText('Bob')[0].closest('button')!)
    expect(screen.getByRole('heading', { name: 'Bob', hidden: true })).toBeDefined()

    resolveDelete()
    await waitFor(() => expect(screen.queryByText('Alice')).toBeNull())
    expect(screen.getByRole('heading', { name: 'Bob' })).toBeDefined()
  })

  it('does not update the new account cache or selection when user switches account before delete resolves', async () => {
    useCallHistoryState.useLive = true
    const viewer1Items = [makeCallResponse({ id: 'a1', startedAt: '2026-11-30T10:03:00Z' })]
    const viewer2Items = [
      makeCallResponse({
        id: 'v2-call',
        callerId: 'viewer-2',
        calleeId: 'peer-carol',
        callee: { id: 'peer-carol', username: 'carol', fullName: 'Carol' },
        startedAt: '2026-11-30T11:00:00Z',
      }),
    ]
    listCalls.mockImplementation(async () => ({
      items: useAuthState.current.user?.id === 'viewer-2' ? viewer2Items : viewer1Items,
      hasMore: false,
      nextCursor: null,
    }))
    let resolveDelete!: () => void
    deleteHistoryEntry.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve
        }),
    )

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const i18n = createInstance()
    await i18n.init({
      lng: 'en',
      resources: { en: { translation: en }, vi: { translation: viLocale } },
      interpolation: { escapeValue: false },
    })
    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <CallsView />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    )

    fireEvent.click((await screen.findAllByText('Alice'))[0].closest('button')!)
    const deleteLabel = i18n.t('chat.deleteCallHistoryEntry')
    fireEvent.click(screen.getByRole('button', { name: deleteLabel }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: deleteLabel }))
    await waitFor(() => expect(deleteHistoryEntry).toHaveBeenCalledTimes(1))

    useAuthState.current = { user: { id: 'viewer-2' }, status: 'authenticated' }
    rerender(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <CallsView />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    )

    expect(await screen.findAllByText('Carol')).toBeTruthy()
    resolveDelete()
    await waitFor(() => expect(client.isMutating()).toBe(0))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(client.getQueryState([...queryKeys.calls.history, 'viewer'])?.isInvalidated).toBe(true)
    expect(listCalls).toHaveBeenCalledTimes(2)
    const viewer2Cache = client.getQueryData<{ pages: CallListResponse[] }>([
      ...queryKeys.calls.history,
      'viewer-2',
    ])
    expect(viewer2Cache?.pages[0]?.items.map((item) => item.id)).toEqual(['v2-call'])
  })

  it.each(['success', 'session error'] as const)(
    'refreshes the same account after an old-session deletion ends with %s',
    async (result) => {
      useCallHistoryState.useLive = true
      let items = [makeCallResponse({ id: 'first' })]
      listCalls.mockImplementation(async () => ({ items, hasMore: false, nextCursor: null }))
      let finishDelete!: () => void
      deleteHistoryEntry.mockImplementationOnce(
        () =>
          new Promise<void>((resolve, reject) => {
            finishDelete = () => {
              items = []
              if (result === 'success') resolve()
              else reject(new Error('Session changed'))
            }
          }),
      )
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const originalAuth = useAuthStore.getState()
      client.setQueryData(queryKeys.me, { id: 'viewer' })
      act(() => useAuthStore.setState({ status: 'authenticated' }))
      try {
        const t = await renderCalls(client)
        fireEvent.click((await screen.findAllByText('Alice'))[0].closest('button')!)
        const label = t('chat.deleteCallHistoryEntry')
        fireEvent.click(screen.getByRole('button', { name: label }))
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label }))
        await waitFor(() => expect(deleteHistoryEntry).toHaveBeenCalledOnce())

        act(() => useAuthStore.setState({ generation: originalAuth.generation + 1 }))
        await act(async () => finishDelete())
        await waitFor(() => expect(screen.queryByText('Alice')).toBeNull())
        expect(listCalls).toHaveBeenCalledTimes(2)
      } finally {
        cleanup()
        useAuthStore.setState({ status: originalAuth.status, generation: originalAuth.generation })
      }
    },
  )

  it.each(['unmount', 'new session'] as const)(
    'suppresses a late deletion error after %s',
    async (leavesBy) => {
      useCallHistoryState.useLive = true
      listCalls.mockResolvedValue({
        items: [makeCallResponse({ id: 'first' })],
        hasMore: false,
        nextCursor: null,
      })
      const errorToast = vi.spyOn(toast, 'error')
      let rejectDelete!: (error: Error) => void
      deleteHistoryEntry.mockImplementationOnce(
        () => new Promise<void>((_, reject) => (rejectDelete = reject)),
      )
      const client = new QueryClient()
      const t = await renderCalls(client)
      fireEvent.click((await screen.findAllByText('Alice'))[0].closest('button')!)
      const label = t('chat.deleteCallHistoryEntry')
      fireEvent.click(screen.getByRole('button', { name: label }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label }))
      await waitFor(() => expect(deleteHistoryEntry).toHaveBeenCalledOnce())

      const { generation } = useAuthStore.getState()
      if (leavesBy === 'unmount') cleanup()
      else act(() => useAuthStore.setState({ generation: generation + 1 }))
      try {
        await act(async () => rejectDelete(new Error('Late deletion error')))
        await waitFor(() => expect(client.isMutating()).toBe(0))
        expect(errorToast).not.toHaveBeenCalled()
        expect(screen.queryByRole('dialog')).toBeNull()
      } finally {
        if (leavesBy === 'new session') {
          cleanup()
          useAuthStore.setState({ generation })
        }
      }
    },
  )
})

describe('CallsView pagination', () => {
  const nextCursor = 'next-cursor'
  const firstCall = makeCallResponse({ id: 'first' })
  const firstPage = { items: [firstCall], hasMore: true, nextCursor }
  const nextPage = {
    items: [makeCallResponse({ id: 'older' })],
    hasMore: false,
    nextCursor: null,
  }

  async function renderSelectedGroup() {
    useCallHistoryState.useLive = true
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const t = await renderCalls(client)
    fireEvent.click((await screen.findAllByText('Alice'))[0].closest('button')!)
    return {
      client,
      t,
      detail: within(screen.getByRole('region', { name: t('chat.callDayDetails') })),
    }
  }

  it('retries the failed next-page cursor from the detail view', async () => {
    let failNextPage = true
    listCalls.mockImplementation(async (params?: { cursor?: string }) => {
      if (!params?.cursor) return firstPage
      if (failNextPage) throw new Error('Page two failed')
      return nextPage
    })
    const { detail, t } = await renderSelectedGroup()
    fireEvent.click(detail.getByRole('button', { name: t('chat.loadMoreCalls') }))
    await detail.findByText(t('chat.callsLoadError'))
    expect(detail.queryByRole('button', { name: t('chat.loadMoreCalls') })).toBeNull()
    failNextPage = false
    fireEvent.click(detail.getByRole('button', { name: t('common.retry') }))
    expect(await detail.findByText(/2 calls loaded/)).toBeDefined()
    expect(listCalls).toHaveBeenNthCalledWith(2, { limit: 50, cursor: nextCursor })
    expect(listCalls).toHaveBeenNthCalledWith(3, { limit: 50, cursor: nextCursor })
  })

  it('preserves the in-flight refresh when Load more is pressed', async () => {
    let holdRefresh = false
    let finishRefresh!: (value: CallListResponse) => void
    listCalls.mockImplementation(async (params?: { cursor?: string }) => {
      if (params?.cursor) return nextPage
      if (!holdRefresh) return firstPage
      return new Promise<CallListResponse>((resolve) => (finishRefresh = resolve))
    })
    const { client, detail, t } = await renderSelectedGroup()
    holdRefresh = true
    const historyKey = [...queryKeys.calls.history, 'viewer']
    let refresh!: Promise<void>
    await act(async () => {
      refresh = client.refetchQueries({ queryKey: historyKey })
    })
    const loadMore = detail.getByRole<HTMLButtonElement>('button', {
      name: t('chat.loadMoreCalls'),
    })
    const updatedPage = { ...firstPage, items: [makeCallResponse({ id: 'new' }), firstCall] }
    try {
      await waitFor(() => expect(loadMore.disabled).toBe(true))
      fireEvent.click(loadMore)
      expect(listCalls).toHaveBeenCalledTimes(2)
    } finally {
      await act(async () => {
        finishRefresh(updatedPage)
        await refresh
      })
    }
    const loaded = client.getQueryData<{ pages: CallListResponse[] }>(historyKey)
    expect(loaded?.pages[0]?.items.map((item) => item.id)).toEqual(['new', 'first'])
    await waitFor(() => expect(loadMore.disabled).toBe(false))
    fireEvent.click(loadMore)
    expect(await detail.findByText(/3 calls loaded/)).toBeDefined()
  })
})
