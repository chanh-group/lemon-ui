// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MiddlePanel } from './MiddlePanel'
import type { StoryEntry } from '@/features/story/types/story.types'

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, opts?: { count?: number }) =>
      opts?.count !== undefined ? `${key}:${opts.count}` : key,
    i18n: { language: 'vi' },
  }),
}))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ user: { id: 'me', fullName: 'Nam Hải', username: 'namhai' } }),
}))
vi.mock('@/features/friend/hooks/useFriends', () => ({
  useFriendRequests: () => ({ data: { incoming: [], outgoing: [] }, isError: false }),
}))

const ownStories: StoryEntry[] = [
  {
    id: 'own-1',
    name: 'Nam Hải',
    time: 'Vừa xong',
    createdAt: '2026-12-08T04:00:00.000Z',
    viewed: false,
    mine: true,
    online: true,
    authorId: 'me',
    kind: 'TEXT',
    caption: 'Tin 1',
  },
  {
    id: 'own-2',
    name: 'Nam Hải',
    time: 'Vừa xong',
    createdAt: '2026-12-08T04:10:00.000Z',
    viewed: false,
    mine: true,
    online: true,
    authorId: 'me',
    kind: 'TEXT',
    caption: 'Tin 2',
  },
]

afterEach(cleanup)

describe('MiddlePanel StoriesTab', () => {
  it('shows own posted story cards and opens them on click without showing empty state', () => {
    const onOpenStory = vi.fn()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <MiddlePanel
            tab="stories"
            conversations={[]}
            conversationsLoading={false}
            onRetryConversations={vi.fn()}
            stories={ownStories}
            selectedId={null}
            query=""
            onQuery={vi.fn()}
            onSelectConversation={vi.fn()}
            onOpenStory={onOpenStory}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(screen.queryByText('chat.noStories')).toBeNull()
    expect(screen.getByText('Tin 1')).toBeTruthy()
    expect(screen.getByText('Tin 2')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Tin 2' }))
    expect(onOpenStory).toHaveBeenCalledWith(expect.objectContaining({ id: 'own-2' }))

    fireEvent.click(screen.getByRole('button', { name: 'chat.yourStory' }))
    expect(onOpenStory).toHaveBeenCalledWith(expect.objectContaining({ id: 'own-1' }))
  })
})
