// @vitest-environment happy-dom

import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { applyAppearance, DARK_QUERY, THEME_KEY } from './appearance'
import { getSeason } from './seasonal-calendar'
import vietnameseNewYear from './vietnamese-new-year.json'
import html from '../../index.html?raw'

describe('getSeason (device-local time)', () => {
  it.each(Object.entries(vietnameseNewYear.dates))(
    'uses the Tết date from JSON for %s',
    (year, date) => {
      const firstDay = new Date(Number(year), date.month - 1, date.day)
      expect(firstDay.getMonth() + 1).toBe(date.month)
      expect(firstDay.getDate()).toBe(date.day)
      expect(getSeason(firstDay)).toBe('lunar-new-year')
    },
  )

  it.each([
    [new Date(2026, 11, 23, 23, 59, 59, 999), null],
    [new Date(2026, 11, 24), 'christmas'],
    [new Date(2026, 11, 27, 23, 59, 59, 999), 'christmas'],
    [new Date(2026, 11, 28), null],
    [new Date(2026, 11, 30, 23, 59, 59, 999), null],
    [new Date(2026, 11, 31), 'new-year'],
    [new Date(2027, 0, 1), 'new-year'],
    [new Date(2027, 0, 3, 23, 59, 59, 999), 'new-year'],
    [new Date(2027, 0, 4), null],
    [new Date(2027, 6, 15), null],
    [new Date(2026, 4, 31, 23, 59, 59, 999), null],
    [new Date(2026, 5, 1), 'summer'],
    [new Date(2026, 5, 5, 23, 59, 59, 999), 'summer'],
    [new Date(2026, 5, 6), null],
    [new Date(2026, 8, 1, 23, 59, 59, 999), null],
    [new Date(2026, 8, 2), 'vietnam-national-day'],
    [new Date(2026, 8, 4, 23, 59, 59, 999), 'vietnam-national-day'],
    [new Date(2026, 8, 5), 'back-to-school'],
    [new Date(2026, 8, 8, 23, 59, 59, 999), 'back-to-school'],
    [new Date(2026, 8, 9), null],
    [new Date(2026, 9, 29, 23, 59, 59, 999), null],
    [new Date(2026, 9, 30), 'halloween'],
    [new Date(2026, 10, 2, 23, 59, 59, 999), 'halloween'],
    [new Date(2026, 10, 3), null],
    [new Date(2027, 1, 4, 23, 59, 59, 999), null],
    [new Date(2027, 1, 5), 'lunar-new-year'],
    [new Date(2027, 1, 6), 'lunar-new-year'],
    [new Date(2027, 1, 9, 23, 59, 59, 999), 'lunar-new-year'],
    [new Date(2027, 1, 10), null],
    [new Date(2028, 0, 25), 'lunar-new-year'],
    [new Date(2028, 0, 30), null],
    [new Date(2032, 1, 6), null],
  ])('at %s resolves %s', (now, season) => {
    expect(getSeason(now)).toBe(season)
  })
})

describe('first-paint base theme', () => {
  it.each([
    ['dark', false, 'dark'],
    ['light', true, 'light'],
    [null, true, 'dark'],
    ['invalid', false, 'light'],
    ['blocked', true, 'dark'],
  ])(
    'resolves storage=%s, system dark=%s to %s before the app starts',
    (stored, systemDark, theme) => {
      const markup = new DOMParser().parseFromString(html, 'text/html')
      const script = markup.head.querySelector('#appearance-bootstrap')?.textContent
      expect(script).toBeTruthy()
      runInNewContext(script!, {
        document: markup,
        localStorage: {
          getItem(key: string) {
            expect(key).toBe(THEME_KEY)
            if (stored === 'blocked') throw new Error('Storage unavailable')
            return stored
          },
        },
        matchMedia(query: string) {
          expect(query).toBe(DARK_QUERY)
          return { matches: systemDark }
        },
      })
      expect(markup.documentElement.classList.contains('dark')).toBe(theme === 'dark')
      expect(markup.documentElement.style.colorScheme).toBe(theme)
    },
  )
})

describe('applyAppearance seasonal favicon', () => {
  it('updates the favicon when campaigns change and restores it when inactive', () => {
    const icon = document.createElement('link')
    icon.rel = 'icon'
    icon.href = '/favicon.svg'
    document.head.append(icon)

    try {
      applyAppearance(document.documentElement, 'light', 'christmas')
      expect(icon.getAttribute('href')).toBe('/favicon-christmas.svg')

      applyAppearance(document.documentElement, 'light', 'new-year')
      expect(icon.getAttribute('href')).toBe('/favicon-new-year.svg')

      applyAppearance(document.documentElement, 'dark', 'lunar-new-year')
      expect(icon.getAttribute('href')).toBe('/favicon-lunar-new-year.svg')

      applyAppearance(document.documentElement, 'light', null)
      expect(icon.getAttribute('href')).toBe('/favicon.svg')
    } finally {
      icon.remove()
    }
  })
})
