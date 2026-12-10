// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MiddlePanel } from './MiddlePanel'
import { STORY_MEDIA_KEY } from '@/features/story/hooks/useStories'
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
  vi.unstubAllGlobals()
  getStoryMediaUrlMock.mockReset()
})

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

  it('lazily loads image and video thumbnails for feed stories without mediaUrl and populates media cache', async () => {
    const callbacks: IntersectionObserverCallback[] = []
    class MockIntersectionObserver {
      callback: IntersectionObserverCallback
      constructor(cb: IntersectionObserverCallback) {
        this.callback = cb
        callbacks.push(cb)
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)

    getStoryMediaUrlMock.mockImplementation((id: string) =>
      Promise.resolve(`https://cdn.example/${id}`),
    )

    const feedMediaStories: StoryEntry[] = [
      {
        id: '01950000-0000-7000-8000-000000000001',
        name: 'Nam Hải',
        time: 'Vừa xong',
        createdAt: '2026-12-08T04:00:00.000Z',
        viewed: false,
        mine: true,
        online: true,
        authorId: 'me',
        kind: 'MEDIA',
        mediaType: 'image',
        caption: 'Ảnh đẹp',
      },
      {
        id: '01950000-0000-7000-8000-000000000002',
        name: 'Nam Hải',
        time: 'Vừa xong',
        createdAt: '2026-12-08T04:10:00.000Z',
        viewed: false,
        mine: true,
        online: true,
        authorId: 'me',
        kind: 'MEDIA',
        mediaType: 'video',
        caption: 'Video hay',
      },
    ]

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <MiddlePanel
            tab="stories"
            conversations={[]}
            conversationsLoading={false}
            onRetryConversations={vi.fn()}
            stories={feedMediaStories}
            selectedId={null}
            query=""
            onQuery={vi.fn()}
            onSelectConversation={vi.fn()}
            onOpenStory={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Before intersecting viewport, no media URLs are fetched
    expect(getStoryMediaUrlMock).not.toHaveBeenCalled()

    // Trigger intersection for both cards
    act(() => {
      for (const cb of callbacks) {
        cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
      }
    })

    await waitFor(() => {
      const img = container.querySelector(
        'img[src="https://cdn.example/01950000-0000-7000-8000-000000000001"]',
      )
      const video = container.querySelector(
        'video[src="https://cdn.example/01950000-0000-7000-8000-000000000002"]',
      )
      expect(img).toBeTruthy()
      expect(video).toBeTruthy()
    })

    expect(queryClient.getQueryData(STORY_MEDIA_KEY('01950000-0000-7000-8000-000000000001'))).toBe(
      'https://cdn.example/01950000-0000-7000-8000-000000000001',
    )
    expect(queryClient.getQueryData(STORY_MEDIA_KEY('01950000-0000-7000-8000-000000000002'))).toBe(
      'https://cdn.example/01950000-0000-7000-8000-000000000002',
    )
  })

  it('shows error state, marks media cache stale, and bounds manual retries when thumbnail fails to load', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    let call = 0
    getStoryMediaUrlMock.mockImplementation(() => {
      call += 1
      return Promise.resolve(`https://cdn.example/broken-${call}`)
    })

    const storyId = '01950000-0000-7000-8000-000000000099'
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <MiddlePanel
            tab="stories"
            conversations={[]}
            conversationsLoading={false}
            onRetryConversations={vi.fn()}
            stories={[
              {
                id: storyId,
                name: 'Nam Hải',
                time: 'Vừa xong',
                createdAt: '2026-12-08T04:00:00.000Z',
                viewed: false,
                mine: true,
                online: true,
                authorId: 'me',
                kind: 'MEDIA',
                mediaType: 'image',
                caption: 'Ảnh lỗi',
              },
            ]}
            selectedId={null}
            query=""
            onQuery={vi.fn()}
            onSelectConversation={vi.fn()}
            onOpenStory={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const img1 = await waitFor(() => {
      const el = container.querySelector('img[src="https://cdn.example/broken-1"]')
      expect(el).toBeTruthy()
      return el!
    })

    // Simulate broken image load
    fireEvent.error(img1)
    expect(screen.getByRole('alert', { name: 'chat.storyMediaError' })).toBeTruthy()
    // Cache is marked invalidated/stale without auto-looping
    expect(queryClient.getQueryState(STORY_MEDIA_KEY(storyId))?.isInvalidated).toBe(true)
    expect(getStoryMediaUrlMock).toHaveBeenCalledTimes(1)

    // Retry 1
    fireEvent.click(screen.getByRole('button', { name: 'chat.tryAgain' }))
    const img2 = await waitFor(() => {
      const el = container.querySelector('img[src="https://cdn.example/broken-2"]')
      expect(el).toBeTruthy()
      return el!
    })
    expect(getStoryMediaUrlMock).toHaveBeenCalledTimes(2)

    // Fail again -> Retry 2 (final allowed retry)
    fireEvent.error(img2)
    fireEvent.click(screen.getByRole('button', { name: 'chat.tryAgain' }))
    const img3 = await waitFor(() => {
      const el = container.querySelector('img[src="https://cdn.example/broken-3"]')
      expect(el).toBeTruthy()
      return el!
    })
    expect(getStoryMediaUrlMock).toHaveBeenCalledTimes(3)

    // Fail a 3rd time -> retry button hidden to prevent infinite request loops
    fireEvent.error(img3)
    expect(screen.getByRole('alert', { name: 'chat.storyMediaError' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'chat.tryAgain' })).toBeNull()
  })
})
