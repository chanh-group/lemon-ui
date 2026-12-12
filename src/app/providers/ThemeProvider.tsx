import { createContext, useContext, useEffect, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  applyAppearance,
  DARK_QUERY,
  readSeasonalEnabled,
  readTheme,
  SEASONAL_KEY,
  systemTheme,
  THEME_KEY,
  writePreference,
  type Theme,
} from '@/app/appearance'
import { getSeason, type Season } from '@/app/seasonal-calendar'

interface ThemeContextValue {
  theme: Theme
  toggleTheme: () => void
  season: Season | null
  seasonalEnabled: boolean
  setSeasonalEnabled: (enabled: boolean) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within ThemeProvider')
  return context
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(readTheme)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(DARK_QUERY).matches)
  const [seasonalEnabled, setEnabled] = useState(readSeasonalEnabled)
  const [activeSeason, setActiveSeason] = useState(() => getSeason(new Date()))
  const theme = preference ?? systemTheme(systemDark)
  const season = seasonalEnabled ? activeSeason : null

  useLayoutEffect(() => {
    applyAppearance(document.documentElement, theme, season)
  }, [theme, season])

  useEffect(() => {
    const media = window.matchMedia(DARK_QUERY)
    const syncSystemTheme = () => setSystemDark(media.matches)
    const syncPreferences = ({ key }: StorageEvent) => {
      if (key === null || key === THEME_KEY) setPreference(readTheme())
      if (key === null || key === SEASONAL_KEY) {
        const enabled = readSeasonalEnabled()
        if (enabled) setActiveSeason(getSeason(new Date()))
        setEnabled(enabled)
      }
    }
    syncSystemTheme()
    media.addEventListener('change', syncSystemTheme)
    window.addEventListener('storage', syncPreferences)
    return () => {
      media.removeEventListener('change', syncSystemTheme)
      window.removeEventListener('storage', syncPreferences)
    }
  }, [])

  useEffect(() => {
    if (!seasonalEnabled) return
    const syncSeason = () => {
      if (!document.hidden) setActiveSeason(getSeason(new Date()))
    }
    syncSeason()
    const interval = window.setInterval(syncSeason, 60_000)
    document.addEventListener('visibilitychange', syncSeason)
    window.addEventListener('pageshow', syncSeason)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', syncSeason)
      window.removeEventListener('pageshow', syncSeason)
    }
  }, [seasonalEnabled])

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setPreference(next)
    writePreference(THEME_KEY, next)
  }

  function setSeasonalEnabled(enabled: boolean) {
    if (enabled) setActiveSeason(getSeason(new Date()))
    setEnabled(enabled)
    writePreference(SEASONAL_KEY, enabled ? 'on' : 'off')
  }

  return (
    <ThemeContext.Provider
      value={{ theme, toggleTheme, season, seasonalEnabled, setSeasonalEnabled }}
    >
      {children}
    </ThemeContext.Provider>
  )
}
