// @vitest-environment happy-dom
import { cleanup, render, renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { Activity, type ReactNode } from 'react'
import { GroupCallProvider } from './GroupCallContext'
import { useGroupCall } from './group-call-context'
import { groupCallApi, keepaliveGroupLeave } from '../api/group-call.api'
import { ids, groupSnapshot, syncResult } from '../testing/groupFixtures'
import { GROUP_CALL } from '../constants'
import { playIncomingRingtone } from '../utils/callSounds'

const state = vi.hoisted(() => ({
  popup: { closed: false, postMessage: vi.fn(), focus: vi.fn() },
  listeners: new Map<string, Set<(data: unknown) => void>>(),
}))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: '10000000-0000-4000-8000-000000000004' },
  }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../utils/callSounds', () => ({ playIncomingRingtone: vi.fn() }))
vi.mock('../utils/callWindow', () => ({
  getCallPopup: () => (state.popup.closed ? null : state.popup),
  forgetCallPopup: vi.fn(),
  openCallWindow: vi.fn(),
}))
vi.mock('../utils/groupTimeline', () => ({
  refreshGroupCallCard: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../api/group-call.api', () => ({
  groupCallApi: { sync: vi.fn(), leave: vi.fn(), reject: vi.fn() },
  keepaliveGroupLeave: vi.fn(),
}))
vi.mock('@/lib/socket', () => ({
  isChatSocketReady: () => false,
  getChatSocket: () => ({
    on: (name: string, callback: (data: unknown) => void) => {
      if (!state.listeners.has(name)) state.listeners.set(name, new Set())
      state.listeners.get(name)!.add(callback)
    },
    off: (name: string, callback: (data: unknown) => void) =>
      state.listeners.get(name)?.delete(callback),
  }),
}))
beforeEach(() => {
  vi.clearAllMocks()
  state.popup.closed = false
  state.listeners.clear()
  vi.mocked(playIncomingRingtone).mockImplementation(() => vi.fn())
  vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult())
  window.history.replaceState({}, '', '/')
})
afterEach(cleanup)
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return renderHook(() => useGroupCall(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <GroupCallProvider>{children}</GroupCallProvider>
      </QueryClientProvider>
    ),
  })
}
function metadata(
  origin = window.location.origin,
  source: Window | null = state.popup as unknown as Window,
) {
  window.dispatchEvent(
    new MessageEvent('message', {
      origin,
      source,
      data: {
        type: 'LEMON_GROUP_SESSION',
        userId: ids.me,
        conversationId: ids.conversation,
        callId: ids.call,
        joinAttemptId: ids.attempt,
        previousJoinAttemptId: null,
        intent: 'resume',
      },
    }),
  )
}
function emit(name: string, data: unknown) {
  state.listeners.get(name)?.forEach((callback) => callback(data))
}
function incoming() {
  emit('call:incoming', {
    kind: 'GROUP',
    callId: ids.call,
    conversationId: ids.conversation,
    caller: groupSnapshot().caller,
    media: 'VIDEO',
    ringExpiresAt: '2030-12-08T10:00:45.000Z',
    placeholderMessageId: ids.message,
  })
}

describe('group parent and realtime lifecycle', () => {
  it('restarts incoming ringing when effects reconnect while the invitation state is preserved', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const tree = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <QueryClientProvider client={client}>
          <GroupCallProvider>
            <span>Chat</span>
          </GroupCallProvider>
        </QueryClientProvider>
      </Activity>
    )
    const view = render(tree('visible'), { reactStrictMode: true })
    act(incoming)
    expect(playIncomingRingtone).toHaveBeenCalledTimes(1)
    const firstStop = vi.mocked(playIncomingRingtone).mock.results[0].value
    view.rerender(tree('hidden'))
    expect(firstStop).toHaveBeenCalledTimes(1)
    view.rerender(tree('visible'))
    const playbacks = vi.mocked(playIncomingRingtone).mock.results
    expect(playbacks.length).toBeGreaterThanOrEqual(2)
    playbacks.slice(0, -1).forEach(({ value: stop }) => expect(stop).toHaveBeenCalledTimes(1))
    const activeStop = playbacks.at(-1)!.value
    expect(activeStop).not.toHaveBeenCalled()
    act(() =>
      emit('call:ended', {
        kind: 'GROUP',
        callId: ids.call,
        conversationId: ids.conversation,
      }),
    )
    expect(activeStop).toHaveBeenCalledTimes(1)
    view.unmount()
    expect(activeStop).toHaveBeenCalledTimes(1)
  })
  it('does not restart ringing for duplicate incoming events and stops on self accept', () => {
    setup()
    act(incoming)
    act(incoming)
    expect(playIncomingRingtone).toHaveBeenCalledTimes(1)
    const stop = vi.mocked(playIncomingRingtone).mock.results[0].value
    act(() =>
      emit('call:participant-accepted', {
        kind: 'GROUP',
        callId: ids.call,
        conversationId: ids.conversation,
        userId: ids.other,
        joinAttemptId: ids.attempt,
      }),
    )
    expect(stop).not.toHaveBeenCalled()
    act(() =>
      emit('call:participant-accepted', {
        kind: 'GROUP',
        callId: ids.call,
        conversationId: ids.conversation,
        userId: ids.me,
        joinAttemptId: ids.attempt,
      }),
    )
    expect(stop).toHaveBeenCalledTimes(1)
  })
  it('does not play incoming ringing in the call popup', () => {
    window.history.replaceState({}, '', `/call/${ids.conversation}`)
    setup()
    act(incoming)
    expect(playIncomingRingtone).not.toHaveBeenCalled()
  })
  it('does not send a second termination when the group call is already ended', () => {
    const { result } = setup()
    metadata()
    act(() =>
      result.current.store.end({
        kind: 'GROUP',
        callId: ids.call,
        conversationId: ids.conversation,
      }),
    )
    window.dispatchEvent(new Event('beforeunload'))
    expect(keepaliveGroupLeave).not.toHaveBeenCalled()
  })
  it('parent reload/closure sends personal keepalive Leave with the exact attempt', () => {
    setup()
    metadata()
    act(() => {
      window.dispatchEvent(new Event('beforeunload'))
    })
    expect(keepaliveGroupLeave).toHaveBeenCalledWith(ids.call, ids.attempt)
    expect(state.popup.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'LEMON_GROUP_PARENT_LEAVE', joinAttemptId: ids.attempt }),
      window.location.origin,
    )
  })
  it('ignores wrong origin and wrong source, and direct popup metadata cannot trigger group Leave', () => {
    setup()
    metadata('https://untrusted.example')
    metadata(window.location.origin, window)
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: state.popup as unknown as Window,
        data: { type: 'LEMON_CALL_TERMINATE', callId: ids.call },
      }),
    )
    window.dispatchEvent(new Event('beforeunload'))
    expect(keepaliveGroupLeave).not.toHaveBeenCalled()
  })
  it('confirmed child closure leaves instead of ending the room', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(groupCallApi.leave).mockResolvedValue(groupSnapshot({ myState: 'LEFT' }))
      setup()
      metadata()
      state.popup.closed = true
      await act(() => vi.advanceTimersByTimeAsync(GROUP_CALL.WINDOW_CHECK_MS))
      expect(groupCallApi.leave).toHaveBeenCalledWith(ids.call, {
        joinAttemptId: ids.attempt,
        reason: 'WINDOW_CLOSED',
      })
    } finally {
      vi.useRealTimers()
    }
  })
  it('a different participant accepting does not close my invitation; self accept does', async () => {
    const { result } = setup()
    const envelope = { kind: 'GROUP', callId: ids.call, conversationId: ids.conversation }
    act(() =>
      emit('call:incoming', {
        ...envelope,
        caller: groupSnapshot().caller,
        media: 'VIDEO',
        ringExpiresAt: '2030-12-08T10:00:45.000Z',
        placeholderMessageId: ids.message,
      }),
    )
    expect(result.current.incoming?.callId).toBe(ids.call)
    act(() =>
      emit('call:participant-accepted', {
        ...envelope,
        userId: ids.other,
        joinAttemptId: ids.attempt,
      }),
    )
    expect(result.current.incoming?.callId).toBe(ids.call)
    act(() =>
      emit('call:participant-accepted', {
        ...envelope,
        userId: ids.me,
        joinAttemptId: ids.attempt,
      }),
    )
    await waitFor(() => expect(result.current.incoming).toBeNull())
  })
  it('registers all thirteen group events once and removes listeners on unmount', () => {
    const { unmount } = setup()
    expect([...state.listeners.keys()].filter((name) => name.startsWith('call:'))).toHaveLength(13)
    unmount()
    expect([...state.listeners.values()].every((listeners) => listeners.size === 0)).toBe(true)
  })
})
