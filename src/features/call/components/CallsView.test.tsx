// @vitest-environment happy-dom
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CallsView } from './CallsView'

const startCall = vi.fn()
const toggleSidebar = vi.fn()
const deleteHistoryEntry = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, options?: { count?: number; name?: string }) => {
      if (key === 'chat.loadedCallCount') return `${options?.count} calls loaded`
      if (key === 'chat.callBack') return `Call back ${options?.name}`
      return key
    },
  }),
}))
vi.mock('@/features/call/context/CallContext', () => ({ useCall: () => ({ startCall }) }))
vi.mock('@/features/call/api/call.api', () => ({ callApi: { deleteHistoryEntry } }))
vi.mock('@/features/shell/components/SidebarPanelContext', () => ({
  useSidebarPanel: () => ({ open: true, toggle: toggleSidebar }),
}))
vi.mock('@/features/shell/components/SideNav', () => ({
  SideNav: ({ onToggleSidebar }: { onToggleSidebar: () => void }) => (
    <button onClick={onToggleSidebar}>Toggle panel</button>
  ),
}))
vi.mock('@/features/call/components/CallsHeaderActions', () => ({
  CallsHeaderActions: () => <span />,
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

describe('CallsView', () => {
  it('groups calls by peer and day, calls back, and deletes one history entry', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <CallsView />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getAllByText('Alice')[1].closest('button')!)
    expect(screen.getByRole('heading', { name: 'Alice' })).toBeDefined()
    expect(screen.getAllByText('Bob')).toHaveLength(2)
    expect(screen.getByText(/chat.callVideoLabel/)).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Call back Alice' }))
    expect(startCall).toHaveBeenCalledWith({
      conversationId: 'conv-a',
      media: 'video',
      peerName: 'Alice',
      peerAvatar: undefined,
    })
    fireEvent.click(screen.getByText('Toggle panel'))
    expect(toggleSidebar).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'chat.deleteCallHistoryEntry' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'chat.deleteCallHistoryEntry' }).at(-1)!)
    await waitFor(() => expect(deleteHistoryEntry.mock.calls[0]?.[0]).toBe('a'))
  })
})
