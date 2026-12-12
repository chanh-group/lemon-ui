import { getSeason, type Season } from './seasonal-calendar'

export type Theme = 'light' | 'dark'

export const THEME_KEY = 'lemonchat.theme'
export const SEASONAL_KEY = 'lemonchat.seasonal-themes'
export const DARK_QUERY = '(prefers-color-scheme: dark)'

function readPreference(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writePreference(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // The preference still applies in memory when storage is unavailable.
  }
}

export function readTheme(): Theme | null {
  const value = readPreference(THEME_KEY)
  return value === 'light' || value === 'dark' ? value : null
}

export function readSeasonalEnabled(): boolean {
  return readPreference(SEASONAL_KEY) !== 'off'
}

export function systemTheme(dark: boolean): Theme {
  return dark ? 'dark' : 'light'
}

export function applyAppearance(root: HTMLElement, theme: Theme, season: Season | null) {
  root.classList.toggle('dark', theme === 'dark')
  root.dataset.theme = theme
  root.style.colorScheme = theme
  if (season) root.dataset.season = season
  else delete root.dataset.season

  const icon = root.ownerDocument.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (icon) icon.setAttribute('href', season ? `/favicon-${season}.svg` : '/favicon.svg')
}

export function initializeAppearance() {
  const theme = readTheme() ?? systemTheme(window.matchMedia(DARK_QUERY).matches)
  const season = readSeasonalEnabled() ? getSeason(new Date()) : null
  applyAppearance(document.documentElement, theme, season)
}
