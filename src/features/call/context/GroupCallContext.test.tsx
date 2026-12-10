// @vitest-environment happy-dom
import { cleanup, render, renderHook, act, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { Activity, type ReactNode } from 'react'
import { GroupCallProvider } from './GroupCallContext'
import { useGroupCall } from './group-call-context'
import { groupCallApi, keepaliveGroupLeave, keepaliveGroupReject } from '../api/group-call.api'
import { restoreCallPopup } from '../utils/callWindow'
import { deferred, ids, groupSnapshot, syncResult } from '../testing/groupFixtures'
import { refreshGroupCallCard } from '../utils/groupTimeline'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { GROUP_CALL } from '../constants'
import { playIncomingRingtone } from '../utils/callSounds'

const state = vi.hoisted(() => ({
  popup: { closed: false, postMessage: vi.fn(), focus: vi.fn() },
  popupKnown: true,
  listeners: new Map<string, Set<(data: unknown) => void>>(),
}))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: { id: '10000000-0000-4000-8000-000000000004' },
  }),
}))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('../utils/callSounds', () => ({ playIncomingRingtone: vi.fn() }))
vi.mock('../utils/callWindow', () => ({
  getCallPopup: () => (!state.popupKnown || state.popup.closed ? null : state.popup),
  restoreCallPopup: vi.fn(() => {
    state.popupKnown = true
    return true
  }),
  forgetCallPopup: vi.fn(),
  openCallWindow: vi.fn(),
}))
vi.mock('../utils/groupTimeline', () => ({
  refreshGroupCallCard: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../api/group-call.api', () => ({
  groupCallApi: { sync: vi.fn(), leave: vi.fn(), reject: vi.fn() },
  keepaliveGroupLeave: vi.fn(),
  keepaliveGroupReject: vi.fn(),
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
  vi.mocked(refreshGroupCallCard).mockReset().mockResolvedValue(undefined)
  state.popup.closed = false
  state.popupKnown = true
  sessionStorage.clear()
  state.listeners.clear()
  vi.mocked(playIncomingRingtone).mockImplementation(() => vi.fn())
  vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult())
  window.history.replaceState({}, '', '/')
})

describe('group call card refresh queue', () => {
  const updated = (messageId = ids.message) =>
    emit('call:timeline-updated', {
      kind: 'GROUP',
      callId: ids.call,
      conversationId: ids.conversation,
      placeholderMessageId: messageId,
    })

  it.each(['resolve', 'reject'] as const)(
    'coalesces pending events into a sequential follow-up after the first request %ss',
    async (outcome) => {
      const first = deferred<void>()
      const second = deferred<void>()
      const third = deferred<void>()
      const refresh = vi.mocked(refreshGroupCallCard)
      refresh
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise)
        .mockReturnValueOnce(third.promise)
      setup()
      act(() => {
        updated()
        updated()
        updated()
      })
      expect(refresh).toHaveBeenCalledTimes(1)
      await act(async () => {
        if (outcome === 'resolve') first.resolve()
        else first.reject(new Error('Read failed'))
      })
      expect(refresh).toHaveBeenCalledTimes(2)
      act(() => {
        updated()
        updated()
      })
      expect(refresh).toHaveBeenCalledTimes(2)
      await act(async () => second.resolve())
      expect(refresh).toHaveBeenCalledTimes(3)
      await act(async () => third.resolve())
      expect(refresh).toHaveBeenCalledTimes(3)
      // The finished entry must be cleared so a later event starts a fresh read.
      act(() => updated())
      expect(refresh).toHaveBeenCalledTimes(4)
    },
  )

  it('updates different cards independently', async () => {
    const first = deferred<void>()
    vi.mocked(refreshGroupCallCard).mockReturnValue(first.promise)
    setup()
    act(() => {
      updated()
      updated(ids.other)
      updated()
    })
    expect(refreshGroupCallCard).toHaveBeenCalledTimes(2)
    expect(refreshGroupCallCard).toHaveBeenLastCalledWith(
      expect.any(QueryClient),
      ids.conversation,
      ids.other,
    )
    await act(async () => first.resolve())
    expect(refreshGroupCallCard).toHaveBeenCalledTimes(3)
  })

  it('does not run a queued follow-up after unmount', async () => {
    const first = deferred<void>()
    vi.mocked(refreshGroupCallCard).mockReturnValueOnce(first.promise)
    const { unmount } = setup()
    act(() => {
      updated()
      updated()
    })
    unmount()
    await act(async () => first.resolve())
    expect(refreshGroupCallCard).toHaveBeenCalledTimes(1)
  })

  it('discards the pending follow-up if the session changes without another event', async () => {
    const first = deferred<void>()
    vi.mocked(refreshGroupCallCard).mockReturnValueOnce(first.promise)
    setup()
    act(() => {
      updated()
      updated()
    })
    const generation = useAuthStore.getState().generation
    act(() => useAuthStore.setState({ generation: generation + 1 }))
    try {
      await act(async () => first.resolve())
      expect(refreshGroupCallCard).toHaveBeenCalledTimes(1)
    } finally {
      act(() => useAuthStore.setState({ generation }))
    }
  })

  it('does not carry queued reads into another session or delete its new request entry', async () => {
    const first = deferred<void>()
    const nextSession = deferred<void>()
    const followUp = deferred<void>()
    const refresh = vi.mocked(refreshGroupCallCard)
    refresh
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(nextSession.promise)
      .mockReturnValueOnce(followUp.promise)
    setup()
    act(() => {
      updated()
      updated()
    })
    const generation = useAuthStore.getState().generation
    act(() => useAuthStore.setState({ generation: generation + 1 }))
    try {
      act(() => updated())
      expect(refresh).toHaveBeenCalledTimes(2)
      await act(async () => first.resolve())
      expect(refresh).toHaveBeenCalledTimes(2)
      act(() => updated())
      expect(refresh).toHaveBeenCalledTimes(2)
      await act(async () => nextSession.resolve())
      expect(refresh).toHaveBeenCalledTimes(3)
      await act(async () => followUp.resolve())
      expect(refresh).toHaveBeenCalledTimes(3)
    } finally {
      act(() => useAuthStore.setState({ generation }))
    }
  })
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
  it('keeps an active popup on parent toolbar refresh without sending Leave or a termination message', () => {
    setup()
    metadata()
    act(() => {
      window.dispatchEvent(new Event('beforeunload'))
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(keepaliveGroupLeave).not.toHaveBeenCalled()
    expect(groupCallApi.leave).not.toHaveBeenCalled()
    expect(state.popup.postMessage).not.toHaveBeenCalled()
  })
  it.each([{ key: 'F5' }, { key: 'r', ctrlKey: true }, { key: 'R', metaKey: true }])(
    'keeps an active popup when the parent reloads with $key',
    (keys) => {
      const { unmount } = setup()
      metadata()
      window.dispatchEvent(new KeyboardEvent('keydown', keys))
      window.dispatchEvent(new Event('beforeunload'))
      window.dispatchEvent(new Event('pagehide'))
      unmount()
      expect(keepaliveGroupLeave).not.toHaveBeenCalled()
      expect(state.popup.postMessage).not.toHaveBeenCalled()
      expect(JSON.parse(sessionStorage.getItem(GROUP_CALL.PARENT_SESSION_KEY)!)).toMatchObject({
        callId: ids.call,
        joinAttemptId: ids.attempt,
      })
    },
  )
  it('does not treat effect cleanup as closing the parent tab', () => {
    const { unmount } = setup()
    metadata()
    unmount()
    expect(keepaliveGroupLeave).not.toHaveBeenCalled()
    expect(state.popup.postMessage).not.toHaveBeenCalled()
  })
  it('does not infer popup closure from the lost Window reference after parent reload', async () => {
    vi.useFakeTimers()
    try {
      const first = setup()
      metadata()
      first.unmount()
      state.popupKnown = false
      setup()
      await act(() => vi.advanceTimersByTimeAsync(GROUP_CALL.WINDOW_CHECK_MS * 2))
      expect(keepaliveGroupLeave).not.toHaveBeenCalled()
      expect(groupCallApi.leave).not.toHaveBeenCalled()
      // Unload before the popup reattaches may be another toolbar refresh.
      // Only the popup can observe that the opener actually closed.
      window.dispatchEvent(new Event('beforeunload'))
      expect(keepaliveGroupLeave).not.toHaveBeenCalled()
      expect(state.popup.postMessage).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
  it('reattaches only the existing group popup after the parent reloads', async () => {
    vi.useFakeTimers()
    try {
      const first = setup()
      metadata()
      first.unmount()
      state.popupKnown = false
      setup()
      const child = {
        ...state.popup,
        opener: window,
        location: { pathname: `/call/${ids.conversation}` },
      }
      metadata(window.location.origin, child as unknown as Window)
      expect(restoreCallPopup).toHaveBeenCalledExactlyOnceWith(child)
      vi.mocked(groupCallApi.leave).mockResolvedValue(groupSnapshot({ myState: 'LEFT' }))
      child.closed = true
      await act(() => vi.advanceTimersByTimeAsync(GROUP_CALL.WINDOW_CHECK_MS))
      expect(groupCallApi.leave).toHaveBeenCalledWith(ids.call, {
        joinAttemptId: ids.attempt,
        reason: 'WINDOW_CLOSED',
      })
      expect(sessionStorage.getItem(GROUP_CALL.PARENT_SESSION_KEY)).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
  it('rejects an unrelated Window trying to reattach after reload', () => {
    const first = setup()
    metadata()
    first.unmount()
    state.popupKnown = false
    setup()
    const stranger = {
      ...state.popup,
      opener: null,
      location: { pathname: `/call/${ids.conversation}` },
    }
    metadata(window.location.origin, stranger as unknown as Window)
    expect(restoreCallPopup).not.toHaveBeenCalled()
  })
  it('keeps an unanswered invitation on parent F5 and restores it from sync after reload', async () => {
    const first = setup()
    act(incoming)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5' }))
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('pagehide'))
    expect(keepaliveGroupReject).not.toHaveBeenCalled()
    first.unmount()
    vi.mocked(groupCallApi.sync).mockResolvedValue(syncResult(groupSnapshot()))
    const restored = setup()
    await act(() => restored.result.current.sync())
    expect(restored.result.current.incoming?.callId).toBe(ids.call)
    expect(playIncomingRingtone).toHaveBeenCalledTimes(2)
  })
  it('rejects an unanswered invitation on unmarked parent unload, including toolbar refresh, like direct', () => {
    setup()
    act(incoming)
    window.dispatchEvent(new Event('beforeunload'))
    window.dispatchEvent(new Event('pagehide'))
    expect(keepaliveGroupReject).toHaveBeenCalledExactlyOnceWith(ids.call)
    expect(keepaliveGroupLeave).not.toHaveBeenCalled()
  })
  it('does not reject a call that the recipient has already accepted', () => {
    setup()
    act(incoming)
    act(() =>
      emit('call:participant-accepted', {
        kind: 'GROUP',
        callId: ids.call,
        conversationId: ids.conversation,
        userId: ids.me,
        joinAttemptId: ids.attempt,
      }),
    )
    metadata()
    window.dispatchEvent(new Event('beforeunload'))
    expect(keepaliveGroupReject).not.toHaveBeenCalled()
    expect(keepaliveGroupLeave).not.toHaveBeenCalled()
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
