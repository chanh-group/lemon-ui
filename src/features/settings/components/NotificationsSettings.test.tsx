// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import '@/i18n'
import i18n from '@/i18n'
import { NotificationsSettings } from './NotificationsSettings'
const info = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { info } }))
afterEach(() => {
  cleanup()
  info.mockReset()
})
it.each(['vi', 'en'])(
  'keeps both switches off and explains unavailable settings in %s',
  async (language) => {
    await i18n.changeLanguage(language)
    const { unmount } = render(<NotificationsSettings />)
    for (const toggle of screen.getAllByRole('switch')) {
      expect(toggle.getAttribute('aria-checked')).toBe('false')
      fireEvent.click(toggle)
      expect(toggle.getAttribute('aria-checked')).toBe('false')
      expect(info).toHaveBeenLastCalledWith(i18n.t('chat.featureComingSoon'))
    }
    expect(info).toHaveBeenCalledTimes(2)
    unmount()
    render(<NotificationsSettings />)
    expect(
      screen
        .getAllByRole('switch')
        .every((toggle) => toggle.getAttribute('aria-checked') === 'false'),
    ).toBe(true)
  },
)
