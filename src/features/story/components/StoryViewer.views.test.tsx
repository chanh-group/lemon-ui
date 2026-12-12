// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StoryEntry } from '../types/story.types'
import { StoryViewer } from './StoryViewer'

const mocks = vi.hoisted(() => ({
  useStoryViews: vi.fn(),
  useStoryReactions: vi.fn(),
}))

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, options?: { count?: number; defaultValue?: string }) =>
      options?.count !== undefined ? `${key}:${options.count}` : (options?.defaultValue ?? key),
    i18n: { resolvedLanguage: 'vi', language: 'vi' },
  }),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/features/story/api/stories.api', () => ({
  getStoryById: vi.fn(() => new Promise(() => {})),
}))
vi.mock('../hooks/useStories', () => {
  const mutation = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false })
  return {
    STORY_MEDIA_KEY: (id: string) => ['stories', 'media', id],
    useStoryMedia: () => ({ data: null }),
    useStoryViews: mocks.useStoryViews,
    useStoryReactions: mocks.useStoryReactions,
    useViewStory: () => mutation(),
    useReactStory: () => mutation(),
    useUnreactStory: () => mutation(),
    useLikeStory: () => mutation(),
    useUnlikeStory: () => mutation(),
    useReplyStory: () => mutation(),
    useUpdateStory: () => mutation(),
    useDeleteStory: () => mutation(),
  }
})

const baseStory: StoryEntry = {
  id: 'story-own',
  name: 'Owner',
  time: 'now',
  viewed: true,
  mine: true,
  online: false,
  kind: 'TEXT',
  caption: 'Aloo',
  allowReactions: true,
  allowReplies: true,
}

function renderViewer(story: StoryEntry) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <StoryViewer story={story} onClose={vi.fn()} />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('StoryViewer owner viewer count', () => {
  it('fetches views immediately for the owner story and renders viewer + reaction counts', () => {
    mocks.useStoryViews.mockReturnValue({
      data: { pages: [{ items: [], totalViewsCount: 5, nextCursor: null, hasMore: false }] },
    })
    mocks.useStoryReactions.mockReturnValue({
      data: { pages: [{ items: [], totalCount: 2, nextCursor: null, hasMore: false }] },
    })

    renderViewer(baseStory)

    expect(mocks.useStoryViews).toHaveBeenCalledWith('story-own')
    const button = screen.getByRole('button', { name: /chat\.storyViewerCount:5/ })
    expect(button.textContent).toContain('chat.storyViewerCount:5')
    expect(button.textContent).toContain('chat.storyReactionCount:2')
  })

  it('falls back to the generic label before views finish loading', () => {
    mocks.useStoryViews.mockReturnValue({ data: undefined })
    mocks.useStoryReactions.mockReturnValue({
      data: { pages: [{ items: [], totalCount: 0, nextCursor: null, hasMore: false }] },
    })

    renderViewer(baseStory)

    expect(mocks.useStoryViews).toHaveBeenCalledWith('story-own')
    const button = screen.getByRole('button', { name: /Người xem/ })
    expect(button.textContent).toContain('Người xem')
    expect(button.textContent).toContain('chat.storyReactionCount:0')
  })

  it('does not fetch viewer counts for another user story', () => {
    mocks.useStoryViews.mockReturnValue({ data: undefined })
    mocks.useStoryReactions.mockReturnValue({ data: undefined })

    renderViewer({ ...baseStory, id: 'story-friend', mine: false })

    expect(mocks.useStoryViews).toHaveBeenCalledWith(undefined)
  })
})
