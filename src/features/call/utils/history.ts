import type { CallEntry } from '../types/call.types'

export function localCallDay(startedAt: string): string {
  const date = new Date(startedAt)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function groupCallsByDay(calls: CallEntry[]): Array<{ day: string; calls: CallEntry[] }> {
  const groups = new Map<string, CallEntry[]>()
  for (const call of calls) {
    const day = localCallDay(call.startedAt)
    const list = groups.get(day) ?? []
    list.push(call)
    groups.set(day, list)
  }
  return [...groups].map(([day, items]) => ({ day, calls: items }))
}
