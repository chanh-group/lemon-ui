// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { queryKeys } from '@/infrastructure/query/keys'
import { useBlockContact, useBlockedUsers, useUnblockUser } from './useRelationships'
import { unavailableRelationshipFixture } from '../testing/relationshipFixtures'
import type { RelationshipSnapshot, BlockedUser } from '../types/relationship.types'
import type { CursorPage } from '@/types/common'

const mocks = vi.hoisted(() => ({ unblock: vi.fn(), block: vi.fn(), list: vi.fn() }))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ userId: 'me', status: 'authenticated' }),
}))
vi.mock('../api/friend.api', () => ({ blockUser: mocks.block }))
vi.mock('../api/relationship.api', () => ({
  unblockUser: mocks.unblock,
  getBlockedUsers: mocks.list,
  getRelationship: vi.fn(),
}))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const entry = (id: string): BlockedUser => ({
  blockedUserId: id,
  blockId: `block-${id}`,
  blockedAt: '2026-12-11',
  user: null,
})
const snapshot: RelationshipSnapshot = {
  ...unavailableRelationshipFixture,
  userId: 'peer',
  state: 'NONE',
}
function setup() {
  useAuthStore.getState().setAccessToken('session-a')
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const cached: InfiniteData<CursorPage<BlockedUser>> = {
    pages: [
      { items: [entry('peer')], hasMore: true, nextCursor: 'cursor-1' },
      { items: [entry('other')], hasMore: false },
    ],
    pageParams: [undefined, 'cursor-1'],
  }
  client.setQueryData(queryKeys.chat.blockedUsers('me'), cached)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return { client, cached, wrapper }
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

describe('relationship mutations', () => {
  it('waits for BE then removes only the target from every page while retaining cursors and total page shape', async () => {
    const { client, wrapper, cached } = setup()
    const pending = deferred<RelationshipSnapshot>()
    mocks.unblock.mockReturnValueOnce(pending.promise)
    const hook = renderHook(() => useUnblockUser(), { wrapper })
    act(() => hook.result.current.mutate({ userId: 'peer', expectedBlockId: 'block-peer' }))
    await waitFor(() => expect(mocks.unblock).toHaveBeenCalledOnce())
    expect(client.getQueryData(queryKeys.chat.blockedUsers('me'))).toEqual(cached)
    await act(async () => pending.resolve(snapshot))
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true))
    expect(client.getQueryData(queryKeys.chat.blockedUsers('me'))).toEqual({
      ...cached,
      pages: [{ ...cached.pages[0], items: [] }, cached.pages[1]],
    })
    expect(client.getQueryData(queryKeys.chat.relationship('me', 'peer'))).toEqual(snapshot)
  })

  it('retains own blocks and disabled contact permissions when BE still reports a new block', async () => {
    const { client, cached, wrapper } = setup()
    const blocked = { ...snapshot, state: 'BLOCKED_BY_ME' as const, ownBlockId: 'new-block' }
    mocks.unblock.mockResolvedValueOnce(blocked)
    const hook = renderHook(() => useUnblockUser(), { wrapper })
    await act(async () =>
      hook.result.current.mutateAsync({ userId: 'peer', expectedBlockId: 'block-peer' }),
    )
    expect(client.getQueryData(queryKeys.chat.blockedUsers('me'))).toEqual(cached)
    expect(
      client.getQueryData<RelationshipSnapshot>(queryKeys.chat.relationship('me', 'peer'))
        ?.permissions.startCall,
    ).toBe(false)
  })

  it('does not alter the list or call success callbacks on error', async () => {
    const { client, cached, wrapper } = setup()
    mocks.unblock.mockRejectedValueOnce(new Error('conflict'))
    const success = vi.fn(),
      failure = vi.fn(),
      hook = renderHook(() => useUnblockUser(), { wrapper })
    act(() =>
      hook.result.current.mutate(
        { userId: 'peer', expectedBlockId: 'block-peer' },
        { onSuccess: success, onError: failure },
      ),
    )
    await waitFor(() => expect(failure).toHaveBeenCalledOnce())
    expect(success).not.toHaveBeenCalled()
    expect(client.getQueryData(queryKeys.chat.blockedUsers('me'))).toEqual(cached)
  })

  it.each(['block', 'unblock'] as const)(
    'discards %s cache/toast callbacks after account generation changes',
    async (kind) => {
      const { client, wrapper, cached } = setup()
      const pending = deferred<RelationshipSnapshot>()
      const success = vi.fn(),
        failure = vi.fn()
      mocks.block.mockReturnValueOnce(pending.promise)
      mocks.unblock.mockReturnValueOnce(pending.promise)
      const hook = renderHook(() => ({ block: useBlockContact(), unblock: useUnblockUser() }), {
        wrapper,
      })
      act(() => {
        if (kind === 'block')
          hook.result.current.block.mutate('peer', { onSuccess: success, onError: failure })
        else
          hook.result.current.unblock.mutate(
            { userId: 'peer', expectedBlockId: 'block-peer' },
            { onSuccess: success, onError: failure },
          )
      })
      await waitFor(() =>
        expect(kind === 'block' ? mocks.block : mocks.unblock).toHaveBeenCalledOnce(),
      )
      act(() => useAuthStore.getState().setAccessToken('session-b'))
      await act(async () => pending.resolve(snapshot))
      expect(client.getQueryData(queryKeys.chat.blockedUsers('me'))).toEqual(cached)
      expect(client.getQueryData(queryKeys.chat.relationship('me', 'peer'))).toBeUndefined()
      expect(success).not.toHaveBeenCalled()
      expect(failure).not.toHaveBeenCalled()
    },
  )

  it('does not fetch the blocked list while its Settings section is closed', () => {
    const { wrapper } = setup()
    renderHook(() => useBlockedUsers(false), { wrapper })
    expect(mocks.list).not.toHaveBeenCalled()
  })
})
