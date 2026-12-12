// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useParams } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROUTES } from '@/config/constants'
import { useConversationQuery } from '@/features/conversation/hooks/useConversations'
import type { ConversationResponse } from '@/features/conversation/types/conversation.types'
import { useConversationMessagesQuery } from '@/features/messaging/hooks/useMessages'
import { NewChatView } from './NewChatView'

const mocks = vi.hoisted(() => ({
  friends: vi.fn(),
  avatarSrc: vi.fn((src: string | null | undefined) => src),
  requests: vi.fn(),
  conversations: vi.fn(),
  conversation: vi.fn(),
  messages: vi.fn(),
  createGroup: vi.fn(),
  createDirectChat: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('@/features/auth/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/auth/api')>()),
  useAuth: () => ({ user: { id: 'viewer' }, userId: 'viewer', status: 'authenticated' }),
}))
vi.mock('@/features/shell/components/SideNav', () => ({ SideNav: () => null }))
vi.mock('@/lib/avatar-loader', async (original) => ({
  ...(await original<typeof import('@/lib/avatar-loader')>()),
  useAvatarSrc: mocks.avatarSrc,
}))
vi.mock('sonner', () => ({ toast: { error: mocks.toastError, success: mocks.toastSuccess } }))
vi.mock('@/features/friend/api/friend.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/friend/api/friend.api')>()),
  getFriends: mocks.friends,
  getFriendRequests: mocks.requests,
}))
vi.mock('@/features/conversation/api/conversation.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/conversation/api/conversation.api')>()),
  getConversations: mocks.conversations,
  getConversationById: mocks.conversation,
  createGroup: mocks.createGroup,
  createDirectChat: mocks.createDirectChat,
}))
vi.mock('@/features/messaging/api/message.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/messaging/api/message.api')>()),
  getConversationMessages: mocks.messages,
}))

const group: ConversationResponse = {
  id: '0193a2b1-0000-7000-8000-000000000020',
  kind: 'GROUP',
  title: 'Project chat',
  lastMessagePreview: null,
  lastMessageAt: null,
  unreadCount: 0,
  createdAt: '2026-12-10T00:00:00.000Z',
}

let queryClient: QueryClient

function MessagesDestination() {
  const { conversationId } = useParams<{ conversationId: string }>()
  useConversationQuery(conversationId ?? null)
  useConversationMessagesQuery(conversationId ?? null)
  return <p role="status">Messages destination</p>
}

function setup(initialEntries: string[] = [ROUTES.newChat]) {
  const router = createMemoryRouter(
    [
      { path: ROUTES.newChat, element: <NewChatView /> },
      { path: ROUTES.messages, element: <MessagesDestination /> },
      { path: ROUTES.conversation, element: <MessagesDestination /> },
    ],
    { initialEntries },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

async function expectInbox(router: ReturnType<typeof setup>) {
  await screen.findByRole('status')
  expect(router.state.location.pathname).toBe(ROUTES.messages)
  expect(mocks.conversation).not.toHaveBeenCalled()
  expect(mocks.messages).not.toHaveBeenCalled()
  expect(mocks.toastError).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mocks.friends.mockResolvedValue([
    { id: 'alice', name: 'Alice', username: 'alice', avatarUrl: null },
    { id: 'bob', name: 'Bob', username: 'bob', avatarUrl: null },
  ])
  mocks.requests.mockResolvedValue({ incoming: [], outgoing: [] })
  mocks.conversations.mockResolvedValue([])
  mocks.conversation.mockResolvedValue(group)
  mocks.messages.mockResolvedValue({ items: [], hasMore: false })
  mocks.createGroup.mockResolvedValue(group)
})

afterEach(() => {
  cleanup()
  queryClient.clear()
  sessionStorage.clear()
})

describe('New Chat navigation', () => {
  it.each([
    { name: 'opened directly', entries: [ROUTES.newChat] },
    {
      name: 'opened from a conversation',
      entries: [`${ROUTES.messages}/${group.id}`, ROUTES.newChat],
    },
  ])(
    'returns to the inbox without loading an invalid conversation when $name',
    async ({ entries }) => {
      const router = setup(entries)
      fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      await expectInbox(router)
    },
  )

  it.each([
    { action: 'chat.newChatActionGroup', heading: 'chat.chooseMembers' },
    { action: 'chat.newChatByUsername', heading: 'chat.newChatByUsername' },
    { action: 'chat.newChatByEmail', heading: 'chat.newChatByEmail' },
    { action: 'chat.friendRequests', heading: 'chat.friendRequests' },
  ])('keeps the nested $action Back action inside New Chat', async ({ action, heading }) => {
    const router = setup()
    fireEvent.click(screen.getByRole('button', { name: action }))
    await within(screen.getByRole('complementary', { name: 'chat.newChat' })).findByRole(
      'heading',
      { name: heading },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByRole('heading', { name: 'chat.newChat' })).toBeTruthy()
    expect(router.state.location.pathname).toBe(ROUTES.newChat)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await expectInbox(router)
  })

  it('returns to the inbox when group creation is skipped without a conversation ID', async () => {
    const router = setup()
    fireEvent.click(screen.getByRole('button', { name: 'chat.newChatActionGroup' }))
    fireEvent.click(screen.getByRole('button', { name: 'chat.skip' }))
    await expectInbox(router)
    expect(mocks.createGroup).not.toHaveBeenCalled()
  })

  it('opens the real conversation returned by successful group creation', async () => {
    const router = setup()
    fireEvent.click(screen.getByRole('button', { name: 'chat.newChatActionGroup' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: /Alice/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Bob/ }))
    fireEvent.click(screen.getByRole('button', { name: 'chat.next' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'chat.groupNamePlaceholder' }), {
      target: { value: group.title },
    })
    fireEvent.click(screen.getByRole('button', { name: 'chat.createGroup' }))
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`${ROUTES.messages}/${group.id}`),
    )
    expect(mocks.createGroup).toHaveBeenCalledTimes(1)
    expect(mocks.createGroup.mock.calls[0]?.[0]).toEqual({
      title: group.title,
      memberIds: ['alice', 'bob'],
      clientRequestId: expect.any(String),
    })
    await waitFor(() => expect(mocks.messages).toHaveBeenCalled())
    expect(mocks.messages.mock.calls.every(([id]) => id === group.id)).toBe(true)
    expect(mocks.toastError).not.toHaveBeenCalled()
  })
})

describe('New Chat contact and group sections', () => {
  beforeEach(() => {
    mocks.friends.mockResolvedValue(
      Array.from({ length: 12 }, (_, index) => ({
        id: `contact-${index + 1}`,
        name: `Contact ${index + 1}`,
        username: `contact${index + 1}`,
        email: `contact${index + 1}@example.test`,
        avatarUrl: null,
      })),
    )
    mocks.conversations.mockResolvedValue(
      Array.from({ length: 12 }, (_, index) => ({
        ...group,
        id: `group-${index + 1}`,
        title: `Group ${index + 1}`,
      })),
    )
  })

  async function sections() {
    const router = setup()
    await screen.findByText('Contact 1')
    await screen.findByText('Group 1')
    return {
      router,
      contacts: screen.getByRole('region', { name: /chat.newChatContacts/ }),
      groups: screen.getByRole('region', { name: /chat.newChatGroups/ }),
    }
  }

  it('limits each section to five rows and supports independent expansion and reset', async () => {
    const { contacts, groups } = await sections()
    expect(within(contacts).getAllByRole('listitem')).toHaveLength(5)
    expect(within(groups).getAllByRole('listitem')).toHaveLength(5)
    expect(within(contacts).getByText('12')).toBeTruthy()
    fireEvent.click(within(contacts).getByRole('button', { name: 'chat.newChatShowMore' }))
    expect(within(contacts).getAllByRole('listitem')).toHaveLength(10)
    expect(within(groups).getAllByRole('listitem')).toHaveLength(5)
    fireEvent.click(within(contacts).getByRole('button', { name: 'chat.newChatShowMore' }))
    expect(within(contacts).getAllByRole('listitem')).toHaveLength(12)
    expect(within(contacts).queryByRole('button', { name: 'chat.newChatShowMore' })).toBeNull()
    fireEvent.click(within(contacts).getByRole('button', { name: 'chat.newChatShowLess' }))
    expect(within(contacts).getAllByRole('listitem')).toHaveLength(5)
  })

  it('collapses sections independently and preserves their expanded display limit', async () => {
    const { contacts, groups } = await sections()
    fireEvent.click(within(contacts).getByRole('button', { name: 'chat.newChatShowMore' }))
    const toggle = within(contacts).getByRole('button', { name: /chat.newChatContacts/ })
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(within(contacts).queryByRole('list')).toBeNull()
    expect(within(groups).getAllByRole('listitem')).toHaveLength(5)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(within(contacts).getAllByRole('listitem')).toHaveLength(10)
  })

  it('searches beyond the first five rows, reopens sections and resets the display limit', async () => {
    const { contacts, groups } = await sections()
    fireEvent.click(within(contacts).getByRole('button', { name: /chat.newChatContacts/ }))
    fireEvent.click(within(groups).getByRole('button', { name: /chat.newChatGroups/ }))
    const search = screen.getByRole('textbox', { name: 'chat.searchPeopleHint' })
    fireEvent.change(search, { target: { value: '12' } })
    const contactResults = screen.getByRole('region', { name: /chat.newChatContacts/ })
    const groupResults = screen.getByRole('region', { name: /chat.newChatGroups/ })
    expect(within(contactResults).getAllByRole('listitem')).toHaveLength(1)
    expect(within(contactResults).getByText('Contact 12')).toBeTruthy()
    expect(within(groupResults).getByText('Group 12')).toBeTruthy()
    fireEvent.change(search, { target: { value: '' } })
    expect(
      within(screen.getByRole('region', { name: /chat.newChatContacts/ })).getAllByRole('listitem'),
    ).toHaveLength(5)
  })

  it('finds contacts by email and distinguishes empty lists from unmatched searches', async () => {
    await sections()
    const search = screen.getByRole('textbox', { name: 'chat.searchPeopleHint' })
    fireEvent.change(search, { target: { value: 'contact12@example.test' } })
    expect(screen.getByText('Contact 12')).toBeTruthy()
    expect(screen.getByText('chat.noGroups')).toBeTruthy()
    fireEvent.change(search, { target: { value: 'no-match' } })
    expect(screen.getByText('chat.noPeople')).toBeTruthy()
    expect(screen.getByText('chat.noGroups')).toBeTruthy()
  })

  it('shows first-time empty messages without pagination controls', async () => {
    mocks.friends.mockResolvedValue([])
    mocks.conversations.mockResolvedValue([])
    setup()
    expect(await screen.findByText('chat.newChatNoContacts')).toBeTruthy()
    expect(await screen.findByText('chat.newChatNoGroups')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'chat.newChatShowMore' })).toBeNull()
  })

  it('opens the correct group from an expanded section', async () => {
    const { router, groups } = await sections()
    fireEvent.click(within(groups).getByRole('button', { name: 'chat.newChatShowMore' }))
    fireEvent.click(within(groups).getByRole('button', { name: /Group 8/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/messages/group-8'))
  })

  it('keeps the block confirmation dialog open on New Chat without navigating to messages', async () => {
    mocks.friends.mockResolvedValue([
      {
        id: 'alice',
        name: 'Alice',
        username: 'alice',
        avatarUrl: null,
        relationship: {
          status: 'ACCEPTED',
          permissions: {
            sendMessage: true,
            call: true,
            block: true,
            unblock: false,
            removeFriend: true,
          },
        },
      },
    ])
    const router = setup()
    const menuTrigger = await screen.findByRole('button', { name: 'chat.moreOptions Alice' })
    fireEvent.keyDown(menuTrigger, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'chat.blockUser' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('chat.blockConfirmTitle')).toBeTruthy()
    expect(mocks.createDirectChat).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe(ROUTES.newChat)

    fireEvent.click(within(dialog).getByRole('button', { name: 'chat.cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(mocks.createDirectChat).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe(ROUTES.newChat)
  })
})

it('passes the group avatar URL through the shared avatar loader in New Chat', async () => {
  mocks.conversations.mockResolvedValue([
    { ...group, avatarUrl: '/api/files/group-avatars/example' },
  ])
  setup()
  await screen.findByText('Project chat')
  expect(mocks.avatarSrc).toHaveBeenCalledWith('/api/files/group-avatars/example')
})
