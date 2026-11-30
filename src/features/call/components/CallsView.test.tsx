// @vitest-environment happy-dom
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CallsView } from './CallsView'

const startCall = vi.fn()
const toggleSidebar = vi.fn()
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
  it('opens the day details and calls the selected peer with the original media', () => {
    render(
      <MemoryRouter>
        <CallsView />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByText(/2 calls loaded/).closest('button')!)
    expect(screen.getAllByText('Alice')).toHaveLength(2)
    expect(screen.getAllByText('Bob')).toHaveLength(2)
    expect(screen.getByText(/chat.callVideoLabel/)).toBeDefined()
    expect(screen.getByText(/chat.callVoiceLabel/)).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Call back Alice' }))
    expect(startCall).toHaveBeenCalledWith({
      conversationId: 'conv-a',
      media: 'video',
      peerName: 'Alice',
      peerAvatar: undefined,
    })
    fireEvent.click(screen.getByText('Toggle panel'))
    expect(toggleSidebar).toHaveBeenCalledOnce()
  })
})
