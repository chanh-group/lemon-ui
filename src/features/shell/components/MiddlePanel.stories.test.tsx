// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MiddlePanel } from './MiddlePanel'
import type { StoryEntry } from '@/features/story/types/story.types'

const getStoryMediaUrlMock = vi.hoisted(() => vi.fn())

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
vi.mock('@/features/story/api/stories.api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/story/api/stories.api')>()),
  getStoryMediaUrl: getStoryMediaUrlMock,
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

afterEach(() => {
  cleanup()
  getStoryMediaUrlMock.mockReset()
})
function Location() {
  return <output data-testid="location">{useLocation().pathname}</output>
}
function setup(stories = ownStories) {
  const onOpenStory = vi.fn(),
    onQuery = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const panel = (entries: StoryEntry[]) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <MiddlePanel
          tab="stories"
          conversations={[]}
          conversationsLoading={false}
          onRetryConversations={vi.fn()}
          stories={entries}
          selectedId={null}
          query=""
          onQuery={onQuery}
          onSelectConversation={vi.fn()}
          onOpenStory={onOpenStory}
        />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const result = render(panel(stories))
  return {
    ...result,
    onOpenStory,
    onQuery,
    rerenderStories: (entries: StoryEntry[]) => result.rerender(panel(entries)),
  }
}
describe('compact Stories tab', () => {
  it('keeps the own story count and viewer entry without thumbnails or duplicate header creation', () => {
    setup()
    expect(screen.getByText('chat.storyCount:2')).toBeTruthy()
    expect(screen.queryByText('Tin 1')).toBeNull()
    expect(screen.queryByText('Tin 2')).toBeNull()
    expect(screen.queryByText('chat.addStoryShort')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'chat.createStoryTitle' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'chat.createStoryTitle' }))
    expect(screen.getByTestId('location').textContent).toBe('/stories/create')
  })
  it('opens own stories from the existing row and retains search', () => {
    const { onOpenStory, onQuery } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'chat.yourStory' }))
    expect(onOpenStory).toHaveBeenCalledWith(expect.objectContaining({ id: 'own-1' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Alice' } })
    expect(onQuery).toHaveBeenCalledWith('Alice')
  })
  it('does not load media thumbnails for own image/video stories', () => {
    const { container } = setup(
      ownStories.map((story, i) => ({ ...story, kind: 'MEDIA', mediaType: i ? 'video' : 'image' })),
    )
    expect(container.querySelector('video')).toBeNull()
    expect(getStoryMediaUrlMock).not.toHaveBeenCalled()
  })
  it('keeps friend story groups clickable', () => {
    const friend = {
      ...ownStories[0],
      id: 'friend-story',
      mine: false,
      name: 'Alice',
      authorId: 'alice',
    }
    const { onOpenStory } = setup([...ownStories, friend])
    fireEvent.click(screen.getByText('Alice'))
    expect(onOpenStory).toHaveBeenCalledWith(expect.objectContaining({ id: 'friend-story' }))
  })
  it('still creates a first story from the My stories row when no own story exists', () => {
    setup([])
    fireEvent.click(screen.getByText('chat.myStories'))
    expect(screen.getByTestId('location').textContent).toBe('/stories/create')
  })
})

it('orders friends by latest post and updates seen rings without moving the rows', () => {
  const alice: StoryEntry = {
    ...ownStories[0],
    id: 'alice',
    name: 'Alice',
    mine: false,
    authorId: 'alice',
    createdAt: '2026-12-12T12:00:00Z',
  }
  const bob: StoryEntry = {
    ...alice,
    id: 'bob',
    name: 'Bob',
    authorId: 'bob',
    createdAt: '2026-12-12T13:00:00Z',
  }
  const { rerenderStories } = setup([alice, bob])
  const rows = () =>
    screen
      .getAllByRole('button')
      .filter(
        (button) => button.textContent?.includes('Alice') || button.textContent?.includes('Bob'),
      )
  expect(rows()[0].textContent).toContain('Bob')
  const aliceRing = () =>
    screen.getByText('Alice').closest('button')!.querySelector('[data-slot="avatar"]')!
  expect(aliceRing().classList.contains('chat-story-ring')).toBe(true)
  rerenderStories([{ ...alice, viewed: true }, bob])
  expect(aliceRing().classList.contains('chat-story-ring')).toBe(false)
  expect(aliceRing().classList.contains('ring-border')).toBe(true)
  expect(rows()[0].textContent).toContain('Bob')
  fireEvent.click(screen.getByText('Alice'))
})
