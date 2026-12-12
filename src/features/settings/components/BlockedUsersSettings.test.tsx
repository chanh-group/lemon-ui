// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BlockedUsersSettings } from './BlockedUsersSettings'
const f = vi.hoisted(() => ({ list: vi.fn(), unblock: vi.fn() }))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ status: 'authenticated', userId: 'me' }),
}))
vi.mock('@/features/friend/api/relationship.api', () => ({
  getBlockedUsers: f.list,
  unblockUser: f.unblock,
  getRelationship: vi.fn(),
}))
vi.mock('@/features/friend/api/friend.api', () => ({ blockUser: vi.fn() }))
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: translate }),
}))
function translate(key: string) {
  return key
}
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
beforeEach(() => {
  vi.resetAllMocks()
})
afterEach(cleanup)
function open() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <QueryClientProvider client={client}>
      <BlockedUsersSettings />
    </QueryClientProvider>,
  )
}
describe('blocked people settings', () => {
  it('displays loading then a confirmed empty list', async () => {
    let resolve!: (data: unknown) => void
    f.list.mockReturnValue(
      new Promise((yes) => {
        resolve = yes
      }),
    )
    open()
    expect(screen.getByRole('status')).toBeTruthy()
    resolve({ items: [], hasMore: false })
    expect(await screen.findByText('chat.noBlockedUsers')).toBeTruthy()
    expect(
      screen
        .getByRole('region', { name: 'chat.blockedUsers' })
        .contains(screen.getByText('chat.blockedUsersEmptyDescription')),
    ).toBe(true)
  })
  it('retries an initial error rather than showing an empty-success state', async () => {
    f.list
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [], hasMore: false })
    open()
    await screen.findByRole('alert')
    expect(screen.queryByText('chat.noBlockedUsers')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(await screen.findByText('chat.noBlockedUsers')).toBeTruthy()
  })
  it('retains the loaded page on pagination failure and supports unavailable profiles', async () => {
    f.list
      .mockResolvedValueOnce({
        items: [{ blockId: 'block', blockedUserId: 'peer', blockedAt: '2026-12-11', user: null }],
        hasMore: true,
        nextCursor: 'cursor',
      })
      .mockRejectedValueOnce(new Error('offline'))
    open()
    await screen.findByText('chat.unavailableAccount')
    fireEvent.click(screen.getByRole('button', { name: 'chat.loadMore' }))
    await screen.findByRole('button', { name: 'common.retry' })
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'chat.unblockAction' })).toBeTruthy()
    await waitFor(() => expect(f.list).toHaveBeenLastCalledWith('cursor', expect.any(AbortSignal)))
  })
})
