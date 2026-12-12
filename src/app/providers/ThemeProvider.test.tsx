// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DARK_QUERY, initializeAppearance, SEASONAL_KEY, THEME_KEY } from '@/app/appearance'
import { ThemeProvider, useTheme } from './ThemeProvider'

function Controls() {
  const { theme, toggleTheme, seasonalEnabled, setSeasonalEnabled } = useTheme()
  return (
    <>
      <button onClick={toggleTheme}>{theme}</button>
      <button onClick={() => setSeasonalEnabled(!seasonalEnabled)}>Seasonal colors</button>
    </>
  )
}

const root = document.documentElement

describe('ThemeProvider', () => {
  let hidden: boolean

  beforeEach(() => {
    hidden = false
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 24))
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
    root.classList.remove('dark')
    root.style.removeProperty('color-scheme')
    delete root.dataset.theme
    delete root.dataset.season
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('applies stored preferences before React renders', () => {
    localStorage.setItem(THEME_KEY, 'dark')
    localStorage.setItem(SEASONAL_KEY, 'off')
    initializeAppearance()
    expect(root.classList.contains('dark')).toBe(true)
    expect(root.style.colorScheme).toBe('dark')
    expect(root.dataset.season).toBeUndefined()
  })

  it('uses system mode until manually overridden and keeps consumers in sync', () => {
    const media = window.matchMedia(DARK_QUERY)
    const matches = vi.spyOn(media, 'matches', 'get').mockReturnValue(false)
    vi.spyOn(window, 'matchMedia').mockReturnValue(media)
    render(
      <ThemeProvider>
        <Controls />
        <Controls />
      </ThemeProvider>,
    )
    expect(screen.getAllByRole('button', { name: 'light' })).toHaveLength(2)

    matches.mockReturnValue(true)
    act(() => media.dispatchEvent(new Event('change')))
    expect(screen.getAllByRole('button', { name: 'dark' })).toHaveLength(2)
    expect(root.dataset.season).toBe('christmas')

    fireEvent.click(screen.getAllByRole('button', { name: 'dark' })[0]!)
    act(() => media.dispatchEvent(new Event('change')))
    expect(screen.getAllByRole('button', { name: 'light' })).toHaveLength(2)
    expect(root.classList.contains('dark')).toBe(false)
    expect(localStorage.getItem(THEME_KEY)).toBe('light')
    expect(root.dataset.season).toBe('christmas')
  })

  it('applies season boundaries to visible and resumed tabs', () => {
    vi.setSystemTime(new Date(2026, 11, 23, 23, 59, 30))
    render(
      <ThemeProvider>
        <Controls />
      </ThemeProvider>,
    )
    expect(root.dataset.season).toBeUndefined()
    act(() => vi.advanceTimersByTime(60_000))
    expect(root.dataset.season).toBe('christmas')

    hidden = true
    vi.setSystemTime(new Date(2026, 11, 28))
    act(() => vi.advanceTimersByTime(60_000))
    expect(root.dataset.season).toBe('christmas')

    hidden = false
    fireEvent(document, new Event('visibilitychange'))
    expect(root.dataset.season).toBeUndefined()
  })

  it('persists seasonal opt-out separately and picks up cross-tab changes', () => {
    localStorage.setItem(THEME_KEY, 'dark')
    render(
      <ThemeProvider>
        <Controls />
      </ThemeProvider>,
    )
    expect(root.dataset.season).toBe('christmas')
    fireEvent.click(screen.getByRole('button', { name: 'Seasonal colors' }))
    expect(root.dataset.season).toBeUndefined()
    expect(localStorage.getItem(SEASONAL_KEY)).toBe('off')
    expect(localStorage.getItem(THEME_KEY)).toBe('dark')

    vi.setSystemTime(new Date(2027, 0, 1))
    localStorage.setItem(SEASONAL_KEY, 'on')
    fireEvent(window, new StorageEvent('storage', { key: SEASONAL_KEY }))
    expect(root.dataset.season).toBe('new-year')
    expect(root.style.colorScheme).toBe('dark')
  })
})
