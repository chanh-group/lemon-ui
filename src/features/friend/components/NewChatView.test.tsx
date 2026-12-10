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
  requests: vi.fn(),
  conversations: vi.fn(),
  conversation: vi.fn(),
  messages: vi.fn(),
  createGroup: vi.fn(),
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
