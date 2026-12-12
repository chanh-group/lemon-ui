// @vitest-environment happy-dom
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { RouterProvider } from 'react-router-dom'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import '@/pages/DashboardPage'
import { router } from './router'

const fixtures = vi.hoisted(() => ({
  stories: [
    {
      id: 'story',
      authorId: 'friend',
      name: 'Friend',
      createdAt: '2026-12-12T12:00:00Z',
      mine: false,
      viewed: false,
      kind: 'TEXT',
      time: 'Now',
    },
  ],
  conversations: [
    {
      id: 'conversation',
      name: 'Friend',
      isGroup: false,
      partnerId: 'friend',
      unread: 0,
      preview: '',
      time: '',
      online: false,
    },
  ],
}))
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ status: 'authenticated', userId: 'me', user: { id: 'me', fullName: 'Me' } }),
}))
vi.mock('@/features/auth/hooks/useAuth', () => ({ useLogout: () => ({ mutate: vi.fn() }) }))
vi.mock('@/features/call/context/CallContext', () => ({
  CallProvider: ({ children }: { children: ReactNode }) => children,
  useCall: () => ({ startCall: vi.fn() }),
}))
vi.mock('@/features/call/components/CallScreen/CallWindowProvider', () => ({
  CallWindowHost: () => null,
}))
vi.mock('@/features/call/components/IncomingCallModal', () => ({ IncomingCallModal: () => null }))
vi.mock('@/features/call/context/group-call-context', () => ({ useOptionalGroupCall: () => null }))
vi.mock('@/features/friend/hooks/useFriends', () => ({
  useFriendRequests: () => ({ data: { incoming: [], outgoing: [] } }),
}))
vi.mock('@/features/story/hooks/useStories', () => ({
  useStoriesList: () => ({ data: fixtures.stories }),
}))
vi.mock('@/features/messaging/hooks/useMessagingRealtime', () => ({
  useChatRealtime: () => ({ typingUserIds: [], conversationAccess: 'allowed' }),
}))
vi.mock('@/features/conversation/hooks/useConversations', () => ({
  useConversationsQuery: () => ({ data: fixtures.conversations }),
  useConversationQuery: () => ({ data: null }),
  useGroupMembersQuery: () => ({ data: [] }),
}))
vi.mock('@/features/messaging/hooks/useMessages', () => ({
  useConversationMessagesQuery: () => ({ hasLatest: true }),
  useSendMessageMutation: () => ({ mutateAsync: vi.fn() }),
  useMarkReadMutation: () => ({ mutate: vi.fn() }),
  prefetchConversationMessages: vi.fn(),
  isMessageConfirmed: vi.fn(),
}))
vi.mock('@/features/messaging/components/conversation', () => ({
  ConversationView: () => <div>Conversation</div>,
}))
vi.mock('@/features/story/components/StoryViewer', () => ({
  StoryViewer: ({ onClose }: { onClose: () => void }) => (
    <button onClick={onClose}>Close viewer</button>
  ),
}))
vi.mock('@/pages/CallsPage', () => ({ CallsPage: () => <div>Calls page</div> }))

let client: QueryClient
async function open(path: string, state?: object) {
  await router.navigate(path, { state })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}
afterEach(() => {
  cleanup()
  client?.clear()
})
afterAll(() => router.dispose())

describe('Stories routing', () => {
  it('renders the static seasonal backdrop inside the inbox panel', async () => {
    await open('/messages')
    const inbox = await screen.findByRole('region', { name: 'chat.messages' })
    const backdrop = inbox.querySelector('[data-surface="shell"]')
    expect(backdrop?.getAttribute('aria-hidden')).toBe('true')
    expect(backdrop?.children).toHaveLength(0)
  })
  it.each(['/stories', '/stories/'])(
    'opens %s directly without history state and returns to messages from the mobile header',
    async (path) => {
      await open(path)
      await screen.findByRole('heading', { name: 'chat.stories', level: 1 })
      fireEvent.click(screen.getByRole('button', { name: 'chat.backToMessages' }))
      await screen.findByRole('heading', { name: 'chat.messages', level: 1 })
      expect(router.state.location.pathname).toBe('/messages')
    },
  )
  it('derives the selected tab from URL through Back and Forward navigation', async () => {
    await open('/messages')
    await screen.findByRole('heading', { name: 'chat.messages', level: 1 })
    fireEvent.click(screen.getAllByRole('button', { name: 'chat.stories' })[0])
    await screen.findByRole('heading', { name: 'chat.stories', level: 1 })
    expect(router.state.location.pathname).toBe('/stories')
    await act(async () => {
      await router.navigate(-1)
    })
    await screen.findByRole('heading', { name: 'chat.messages', level: 1 })
    await act(async () => {
      await router.navigate(1)
    })
    await screen.findByRole('heading', { name: 'chat.stories', level: 1 })
  })
  it.each(['stories', 'calls'])(
    'redirects legacy state.tab=%s to its canonical route',
    async (tab) => {
      await open('/messages', { tab })
      await waitFor(() => expect(router.state.location.pathname).toBe(`/${tab}`))
      if (tab === 'stories') await screen.findByRole('heading', { name: 'chat.stories', level: 1 })
      else await screen.findByText('Calls page')
    },
  )
  it('opens a story from an inbox avatar on /stories and closes back to the story list', async () => {
    await open('/messages')
    await screen.findByRole('heading', { name: 'chat.messages', level: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'chat.viewStoryOf' }))
    await screen.findByRole('button', { name: 'Close viewer' })
    expect(router.state.location.pathname).toBe('/stories')
    fireEvent.click(screen.getByRole('button', { name: 'Close viewer' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Close viewer' })).toBeNull())
    expect(router.state.location.pathname).toBe('/stories')
  })
})
