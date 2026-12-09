// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { REALTIME_EVENTS } from '@/domain/realtime/constants'
import { queryKeys } from '@/infrastructure/query/keys'
import { useGroupCallRealtime } from './useGroupCallRealtime'
import { GroupCallState } from '../utils/groupCallState'
import { groupSnapshot, ids } from '../testing/groupFixtures'
import { GROUP_CALL } from '../constants'

const socket = vi.hoisted(() => ({ listeners: new Map<string, Set<(data: unknown) => void>>() }))
vi.mock('@/lib/socket', () => ({
  isChatSocketReady: () => false,
  getChatSocket: () => ({
    on: (name: string, callback: (data: unknown) => void) => {
      if (!socket.listeners.has(name)) socket.listeners.set(name, new Set())
      socket.listeners.get(name)!.add(callback)
    },
    off: (name: string, callback: (data: unknown) => void) =>
      socket.listeners.get(name)?.delete(callback),
  }),
}))
beforeEach(() => {
  vi.useFakeTimers()
  socket.listeners.clear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
function setup() {
  const store = new GroupCallState()
  const invited = groupSnapshot().roster[0]
  store.apply(
    groupSnapshot({
      callerId: ids.me,
      hostUserId: ids.me,
      myState: 'JOINED',
      myJoinAttemptId: ids.attempt,
      roster: [
        { ...invited, state: 'JOINED', joinAttemptId: ids.attempt, isHost: true },
        { ...invited, userId: ids.other, fullName: 'Recipient' },
      ],
    }),
  )
  const client = new QueryClient()
  const invalidateQueries = vi.spyOn(client, 'invalidateQueries')
  const options = {
    store,
    userId: ids.me,
    sync: vi.fn().mockResolvedValue(undefined),
    invalidate: vi.fn(),
    onIncoming: vi.fn(),
    onDismiss: vi.fn(),
    onTimeline: vi.fn(),
  }
  renderHook(() => useGroupCallRealtime(options), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
    reactStrictMode: true,
  })
  return { ...options, invalidateQueries }
}
const event = {
  kind: 'GROUP' as const,
  callId: ids.call,
  conversationId: ids.conversation,
  userId: ids.other,
  joinAttemptId: ids.oldAttempt,
  joinedCount: 2,
  hostUserId: ids.me,
  joinedAt: '2026-12-08T10:00:10.000Z',
}
function emit(name: string, data: unknown) {
  act(() => socket.listeners.get(name)?.forEach((callback) => callback(data)))
}
describe('group realtime without join reconciliation requests', () => {
  it('activates the caller directly from participant-joined and does not sync the accompanying event burst', async () => {
    const { store, sync, onTimeline, invalidateQueries } = setup()
    emit(REALTIME_EVENTS.CALL_PARTICIPANT_ACCEPTED, { ...event, joinedCount: 1 })
    expect(store.calls.get(ids.call)?.roster[1].state).toBe('ACCEPTED')
    emit(REALTIME_EVENTS.CALL_PARTICIPANT_JOINED, event)
    expect(store.calls.get(ids.call)).toMatchObject({ status: 'GROUP_ACTIVE', joinedCount: 2 })
    expect(store.calls.get(ids.call)?.roster[1]).toMatchObject({
      state: 'JOINED',
      fullName: 'Recipient',
      joinAttemptId: ids.oldAttempt,
    })
    emit(REALTIME_EVENTS.CALL_UPDATED, {
      ...groupSnapshot(),
      status: 'GROUP_ACTIVE',
      joinedCount: 2,
      hostUserId: ids.me,
      answeredAt: event.joinedAt,
    })
    emit(REALTIME_EVENTS.CALL_HISTORY_UPDATED, event)
    emit(REALTIME_EVENTS.CALL_TIMELINE_UPDATED, { ...event, placeholderMessageId: ids.message })
    await act(() => vi.advanceTimersByTimeAsync(GROUP_CALL.SYNC_COALESCE_MS * 2))
    expect(sync).not.toHaveBeenCalled()
    expect(onTimeline).toHaveBeenCalledWith(ids.conversation, ids.message)
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: queryKeys.calls.history })
  })
  it('updates reconnecting, reconnected and departed members without a room sync', async () => {
    const { store, sync } = setup()
    emit(REALTIME_EVENTS.CALL_PARTICIPANT_JOINED, event)
    emit(REALTIME_EVENTS.CALL_PARTICIPANT_RECONNECTING, { ...event, joinedCount: 1 })
    expect(store.calls.get(ids.call)?.roster[1].state).toBe('RECONNECTING')
    emit(REALTIME_EVENTS.CALL_PARTICIPANT_RECONNECTED, event)
    expect(store.calls.get(ids.call)?.roster[1].state).toBe('JOINED')
    emit(REALTIME_EVENTS.CALL_PARTICIPANT_LEFT, { ...event, joinedCount: 1 })
    expect(store.calls.get(ids.call)?.roster[1].state).toBe('LEFT')
    emit(REALTIME_EVENTS.CALL_PARTICIPANT_JOINED, event)
    expect(store.calls.get(ids.call)?.roster[1].state).toBe('LEFT')
    await act(() => vi.advanceTimersByTimeAsync(GROUP_CALL.SYNC_COALESCE_MS * 2))
    expect(sync).not.toHaveBeenCalled()
  })
  it('reconciles missing roster context instead of inventing a participant profile', async () => {
    const { store, sync } = setup()
    store.calls.clear()
    emit(REALTIME_EVENTS.CALL_PARTICIPANT_JOINED, event)
    await act(() => vi.advanceTimersByTimeAsync(GROUP_CALL.SYNC_COALESCE_MS))
    expect(sync).toHaveBeenCalledTimes(1)
    expect(store.calls.has(ids.call)).toBe(false)
  })
  it('does not revive a terminated call from a late participant event or summary', async () => {
    const { store, sync } = setup()
    emit(REALTIME_EVENTS.CALL_ENDED, { ...event, status: 'COMPLETED', endReason: 'HOST_ENDED' })
    emit(REALTIME_EVENTS.CALL_PARTICIPANT_JOINED, event)
    emit(REALTIME_EVENTS.CALL_UPDATED, { ...groupSnapshot(), status: 'GROUP_ACTIVE' })
    expect(store.calls.get(ids.call)?.status).toBe('COMPLETED')
    await act(() => vi.advanceTimersByTimeAsync(GROUP_CALL.SYNC_COALESCE_MS * 2))
    expect(sync).not.toHaveBeenCalled()
  })
})
