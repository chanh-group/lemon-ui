// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { Window as HappyDOMWindow } from 'happy-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useCallWindow, CallWindowProvider } from './CallWindowProvider'

const appearance = vi.hoisted(() => ({
  theme: 'light' as 'light' | 'dark',
  season: null as 'christmas' | 'new-year' | null,
}))

vi.mock('@/features/auth/api', () => ({ useAuth: () => ({ status: 'authenticated' }) }))
vi.mock('@/app/providers/ThemeProvider', () => ({ useTheme: () => appearance }))

function OpenCall() {
  const { openCall } = useCallWindow()
  return (
    <button onClick={() => openCall({ peerName: 'Alex', media: 'voice', isGroup: false }, vi.fn())}>
      Open call
    </button>
  )
}

describe('CallWindowProvider PiP appearance', () => {
  let pipWindow: HappyDOMWindow | undefined

  afterEach(() => {
    cleanup()
    pipWindow?.close()
    pipWindow = undefined
    delete (window as Window & { documentPictureInPicture?: unknown }).documentPictureInPicture
    appearance.theme = 'light'
    appearance.season = null
  })

  it('syncs theme and season updates into an opened PiP window and reverts them', async () => {
    pipWindow = new HappyDOMWindow()
    Object.defineProperty(pipWindow, 'focus', { value: vi.fn() })
    Object.defineProperty(window, 'documentPictureInPicture', {
      configurable: true,
      value: {
        window: null,
        requestWindow: vi.fn().mockResolvedValue(pipWindow as unknown as Window),
      },
    })

    const view = render(
      <CallWindowProvider>
        <OpenCall />
      </CallWindowProvider>,
    )

    fireEvent.click(view.getByRole('button', { name: 'Open call' }))
    await waitFor(() => {
      expect(pipWindow!.document.documentElement.dataset.theme).toBe('light')
      expect(pipWindow!.document.documentElement.dataset.season).toBeUndefined()
    })

    appearance.theme = 'dark'
    appearance.season = 'christmas'
    view.rerender(
      <CallWindowProvider>
        <OpenCall />
      </CallWindowProvider>,
    )
    await waitFor(() => {
      expect(pipWindow!.document.documentElement.dataset.theme).toBe('dark')
      expect(pipWindow!.document.documentElement.dataset.season).toBe('christmas')
      expect(pipWindow!.document.documentElement.classList.contains('dark')).toBe(true)
      expect(pipWindow!.document.documentElement.style.colorScheme).toBe('dark')
    })

    appearance.theme = 'light'
    appearance.season = null
    await act(async () => {
      view.rerender(
        <CallWindowProvider>
          <OpenCall />
        </CallWindowProvider>,
      )
    })
    expect(pipWindow!.document.documentElement.dataset.theme).toBe('light')
    expect(pipWindow!.document.documentElement.dataset.season).toBeUndefined()
    expect(pipWindow!.document.documentElement.classList.contains('dark')).toBe(false)
    expect(pipWindow!.document.documentElement.style.colorScheme).toBe('light')
  })
})
