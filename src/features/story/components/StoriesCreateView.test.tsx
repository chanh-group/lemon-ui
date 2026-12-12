// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { SidebarPanelProvider } from '@/features/shell/components/SidebarPanelContext'
import { StoriesCreateView } from './StoriesCreateView'

vi.mock(import('react-i18next'), async (importOriginal) => ({
  ...(await importOriginal()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}))
vi.mock('@/features/auth/api', () => ({
  useMe: () => ({
    data: { id: 'u1', fullName: 'Test User', username: 'test' },
    isError: false,
    refetch: vi.fn(),
  }),
}))
vi.mock('@/features/friend/api/friend.api', () => ({
  getAllStoryAudienceFriends: () => Promise.resolve([]),
}))
vi.mock('@/features/auth/hooks/useAuth', () => ({ useLogout: () => ({ mutate: vi.fn() }) }))
vi.mock('@/features/story/hooks/useStories', () => ({
  useStoriesList: () => ({ data: [] }),
  useCreateTextStory: () => ({ isPending: false }),
  useCreateMediaStory: () => ({ isPending: false }),
}))
vi.mock('@/features/story/components/StoryViewer', () => ({ StoryViewer: () => null }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('moves media controls when collapsing and keeps the draft when expanding or resizing', () => {
  let isDesktop = true
  const matchMedia = window.matchMedia.bind(window)
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => {
    const result = matchMedia(query)
    if (query === '(min-width: 48rem)') {
      Object.defineProperty(result, 'matches', { value: isDesktop })
    }
    return result
  })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:story')
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SidebarPanelProvider>
          <StoriesCreateView />
        </SidebarPanelProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const toggle = screen.getByRole('button', { name: 'chat.toggleSidebar' })
  const picker = screen.getByRole('region', { name: 'chat.createStoryTitle' })
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  fireEvent.click(within(picker).getByRole('button', { name: 'chat.createStoryOptionMedia' }))

  const editor = screen.getByRole('region', { name: 'chat.storyEditor' })
  const caption = () =>
    screen.getByRole<HTMLInputElement>('textbox', {
      name: 'chat.storyCaptionPlaceholder',
    })
  const fileInput = () => container.querySelector<HTMLInputElement>('input[type=file]')!
  expect(editor.contains(caption())).toBe(false)
  fireEvent.change(fileInput(), {
    target: { files: [new File(['video'], 'clip.mp4', { type: 'video/mp4' })] },
  })
  fireEvent.change(caption(), { target: { value: 'Story draft' } })
  const video = editor.querySelector('video')!
  Object.defineProperty(video, 'duration', { value: 30 })
  fireEvent.loadedMetadata(video)
  const trimStart = () => within(editor).getByRole('slider', { name: 'chat.storyTrimStart' })
  fireEvent.keyDown(trimStart(), { key: 'ArrowRight' })
  expect(trimStart().getAttribute('aria-valuenow')).toBe('0.1')

  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(editor.contains(fileInput())).toBe(true)
  expect(editor.contains(caption())).toBe(true)
  expect(caption().value).toBe('Story draft')
  expect(editor.querySelector('video')).toBe(video)
  expect(trimStart().getAttribute('aria-valuenow')).toBe('0.1')

  isDesktop = false
  act(() => window.dispatchEvent(new Event('resize')))
  expect(editor.contains(fileInput())).toBe(false)
  expect(caption().value).toBe('Story draft')
  expect(editor.querySelector('video')).toBe(video)

  isDesktop = true
  act(() => window.dispatchEvent(new Event('resize')))
  expect(editor.contains(fileInput())).toBe(true)
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(editor.contains(caption())).toBe(false)
  expect(caption().value).toBe('Story draft')
  expect(trimStart().getAttribute('aria-valuenow')).toBe('0.1')
})

it('returns from story creation to the canonical Stories feed', () => {
  function Location() {
    return <output data-testid="path">{useLocation().pathname}</output>
  }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/stories/create']}>
        <SidebarPanelProvider>
          <StoriesCreateView />
          <Location />
        </SidebarPanelProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(screen.queryByRole('button', { name: 'chat.storyArchive' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'chat.storySettingsTitle' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'chat.backToList' }))
  expect(screen.getByTestId('path').textContent).toBe('/stories')
  client.clear()
})
