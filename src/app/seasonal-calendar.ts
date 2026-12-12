import vietnameseNewYear from './vietnamese-new-year.json'

type CalendarDay = readonly [month: number, day: number]

type Timing = {
  on: CalendarDay | ((year: number) => CalendarDay | undefined)
  mainDays: number
  before?: number
  after?: number
}

const tetDates: Readonly<Partial<Record<number, { month: number; day: number }>>> =
  vietnameseNewYear.dates

const oneDay = { mainDays: 1, before: 1, after: 2 } as const

const seasons = [
  { id: 'christmas', on: [12, 25], ...oneDay },
  { id: 'new-year', on: [1, 1], ...oneDay },
  { id: 'summer', on: [6, 1], mainDays: 5 },
  { id: 'vietnam-national-day', on: [9, 2], mainDays: 3 },
  { id: 'back-to-school', on: [9, 5], mainDays: 4 },
  { id: 'halloween', on: [10, 31], ...oneDay },
  {
    id: 'lunar-new-year',
    on: (year: number) => {
      const date = tetDates[year]
      return date ? [date.month, date.day] : undefined
    },
    mainDays: 3,
    before: 1,
    after: 1,
  },
] as const satisfies readonly (Timing & { id: string })[]

export type Season = (typeof seasons)[number]['id']

function includesDay({ on, mainDays, before = 0, after = 0 }: Timing, year: number, today: number) {
  const anchor = typeof on === 'function' ? on(year) : on
  if (!anchor) return false
  const [month, day] = anchor
  return (
    today >= Date.UTC(year, month - 1, day - before) &&
    today < Date.UTC(year, month - 1, day + mainDays + after)
  )
}

export function getSeason(now: Date): Season | null {
  const year = now.getFullYear()
  // Use the local calendar date. UTC here only encodes the date for DST-safe arithmetic.
  const today = Date.UTC(year, now.getMonth(), now.getDate())
  const anchorYears = [year - 1, year, year + 1]
  return (
    seasons.find((season) => anchorYears.some((y) => includesDay(season, y, today)))?.id ?? null
  )
}
