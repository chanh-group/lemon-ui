// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StoriesHeaderActions } from './StoriesHeaderActions'

const mocks = vi.hoisted(() => ({ settings: vi.fn(), update: vi.fn() }))
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('@/features/story/hooks/useStories', () => ({
  useStorySettings: mocks.settings,
  useUpdateStorySettings: () => ({ mutateAsync: mocks.update, isPending: false }),
}))
function Location() {
  return <output data-testid="path">{useLocation().pathname}</output>
}
function setup() {
  return render(
    <MemoryRouter initialEntries={['/stories']}>
      <StoriesHeaderActions />
      <Location />
    </MemoryRouter>,
  )
}
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

describe('Stories header actions', () => {
  it('opens the archive directly from the Stories feed without loading settings', () => {
    setup()
    expect(mocks.settings).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'chat.storyArchive' }))
    expect(screen.getByTestId('path').textContent).toBe('/stories/archive')
  })
  it('opens the existing settings dialog on demand and preserves updates', async () => {
    mocks.settings.mockReturnValue({
      data: { viewedReceiptsEnabled: true, archiveEnabled: true },
      isLoading: false,
      isError: false,
    })
    mocks.update.mockResolvedValue({ viewedReceiptsEnabled: false, archiveEnabled: true })
    setup()
    expect(mocks.settings).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'chat.storySettingsTitle' }))
    expect(screen.getByRole('dialog', { name: 'chat.storySettingsTitle' })).toBeTruthy()
    fireEvent.click(screen.getByRole('switch', { name: 'chat.storyReceiptsTitle' }))
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ viewedReceiptsEnabled: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByTestId('path').textContent).toBe('/stories')
  })
})
