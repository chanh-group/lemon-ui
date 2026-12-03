// @vitest-environment happy-dom
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { queryKeys } from '@/infrastructure/query/keys'
import en from '@/locales/en.json'
import viLocale from '@/locales/vi.json'
import { CallsView } from './CallsView'

const startCall = vi.fn()
const toggleSidebar = vi.fn()
const { deleteHistoryEntry, clearHistory } = vi.hoisted(() => ({
  deleteHistoryEntry: vi.fn().mockResolvedValue(undefined),
  clearHistory: vi.fn().mockResolvedValue(undefined),
}))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

vi.mock('@/features/call/context/CallContext', () => ({ useCall: () => ({ startCall }) }))
vi.mock('@/features/call/api/call.api', () => ({ callApi: { deleteHistoryEntry, clearHistory } }))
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
vi.mock('@/features/call/hooks/useCallHistory', () => ({
  useCallHistory: () => ({
    calls: [
      {
        id: 'a',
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
    hasNextPage: false,
  }),
}))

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
    expect(clearHistory).not.toHaveBeenCalled()

    const dialog = await openConfirmation()
    fireEvent.click(dialog.getByRole('button', { name: clearLabel }))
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
