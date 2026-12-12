import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { queryKeys } from '@/infrastructure/query/keys'
import type { MessageResponse } from '../types/message.types'
import {
  confirmVisibleRead,
  isMessageConfirmedRead,
  releaseVisibleRead,
  reserveVisibleRead,
  scheduleReadReconciliation,
  updateInboxCache,
} from './messageReadState'

describe('visible read progress', () => {
  let client: QueryClient
  const message = (id: string, seconds: number) =>
    ({ id, createdAt: `2026-01-01T00:00:0${seconds}Z` }) as MessageResponse
  beforeEach(() => {
    vi.useFakeTimers()
    client = new QueryClient()
    client.setQueryData(queryKeys.chat.liveMessages('c'), [
      message('a', 1),
      message('b', 2),
      message('c', 3),
    ])
  })
  afterEach(() => {
    client.clear()
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('ignores repeated visibility and backward scrolling, even before the debounce flush', () => {
    expect(reserveVisibleRead(client, 'c', 'b')).toBe(true)
    expect(reserveVisibleRead(client, 'c', 'b')).toBe(false)
    expect(reserveVisibleRead(client, 'c', 'a')).toBe(false)
    expect(reserveVisibleRead(client, 'c', 'c')).toBe(true)
  })
  it('allows retry after a failed newest request without releasing a later reservation', () => {
    reserveVisibleRead(client, 'c', 'b')
    reserveVisibleRead(client, 'c', 'c')
    releaseVisibleRead(client, 'c', 'b')
    expect(reserveVisibleRead(client, 'c', 'c')).toBe(false)
    releaseVisibleRead(client, 'c', 'c')
    expect(reserveVisibleRead(client, 'c', 'c')).toBe(true)
  })
  it('shares HTTP confirmations with socket replay handling without marking newer messages read', () => {
    confirmVisibleRead(client, 'c', 'b')
    confirmVisibleRead(client, 'c', 'a')
    expect(isMessageConfirmedRead(client, 'c', message('a', 1))).toBe(true)
    expect(isMessageConfirmedRead(client, 'c', message('b', 2))).toBe(true)
    expect(isMessageConfirmedRead(client, 'c', message('c', 3))).toBe(false)
    expect(reserveVisibleRead(client, 'c', 'a')).toBe(false)
    expect(reserveVisibleRead(client, 'other', 'b')).toBe(false)
  })
  it('coalesces reconciliation and drops old account timers and cursors', () => {
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    confirmVisibleRead(client, 'c', 'c')
    scheduleReadReconciliation(client)
    scheduleReadReconciliation(client)
    vi.advanceTimersByTime(400)
    expect(invalidate).toHaveBeenCalledTimes(1)
    scheduleReadReconciliation(client)
    useAuthStore.getState().markAnonymous()
    vi.advanceTimersByTime(400)
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(isMessageConfirmedRead(client, 'c', message('a', 1))).toBe(false)
    expect(reserveVisibleRead(client, 'c', 'a')).toBe(true)
  })
  it.each(['account', 'query'])(
    'does not apply queued writes after the %s has been replaced',
    async (kind) => {
      const key = queryKeys.chat.conversations
      const old = [{ id: 'old-account', unreadCount: 2 }]
      client.setQueryData(key, old)
      let resolve!: (value: typeof old) => void
      const response = new Promise<typeof old>((done) => {
        resolve = done
      })
      const observer = new QueryObserver(client, {
        queryKey: key,
        queryFn: () => response,
        staleTime: Infinity,
      })
      const unsubscribe = observer.subscribe(() => {})
      try {
        const request = observer.refetch()
        const pending = updateInboxCache(client, () => [])
        if (kind === 'account') useAuthStore.getState().markAnonymous()
        else client.removeQueries({ queryKey: key, exact: true })
        const current = [{ id: 'new-account', unreadCount: 7 }]
        client.setQueryData(key, current)
        await updateInboxCache(client, (rows) => rows?.map((row) => ({ ...row, unreadCount: 6 })))
        resolve(old)
        await pending
        await request
        expect(client.getQueryData(key)).toEqual([{ id: 'new-account', unreadCount: 6 }])
      } finally {
        unsubscribe()
      }
    },
  )
  it('drains reentrant updates and applies events arriving immediately after the drain', async () => {
    const key = queryKeys.chat.conversations
    client.setQueryData(key, [{ id: 'c', unreadCount: 0 }])
    let resolveResponse!: (data: { id: string; unreadCount: number }[]) => void
    const response = new Promise<{ id: string; unreadCount: number }[]>((resolve) => {
      resolveResponse = resolve
    })
    const observer = new QueryObserver(client, {
      queryKey: key,
      queryFn: () => response,
      staleTime: Infinity,
    })
    const unsubscribe = observer.subscribe(() => {})
    let resolveDrained!: () => void
    const drained = new Promise<void>((resolve) => {
      resolveDrained = resolve
    })
    const stopTrace = client.getQueryCache().subscribe((event) => {
      if (
        event.type === 'updated' &&
        event.query === observer.getCurrentQuery() &&
        event.action.type === 'success' &&
        event.action.manual &&
        (event.query.state.data as { unreadCount: number }[])?.[0]?.unreadCount === 2
      )
        resolveDrained()
    })
    try {
      const request = observer.refetch()
      const increment = (rows: Parameters<Parameters<typeof updateInboxCache>[1]>[0]) =>
        rows?.map((row) => ({ ...row, unreadCount: row.unreadCount + 1 }))
      let nested: Promise<void> | undefined
      const first = updateInboxCache(client, (rows) => {
        nested = updateInboxCache(client, increment)
        return increment(rows)
      })
      await drained
      const late = updateInboxCache(client, increment)
      await Promise.all([first, nested, late])
      resolveResponse([{ id: 'c', unreadCount: 0 }])
      await request
      expect(client.getQueryData(key)).toEqual([{ id: 'c', unreadCount: 3 }])
    } finally {
      stopTrace()
      unsubscribe()
    }
  })
})
