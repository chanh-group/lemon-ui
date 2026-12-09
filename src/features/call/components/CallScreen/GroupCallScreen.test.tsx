// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GroupCallScreen } from './GroupCallScreen'
import { groupSnapshot, ids } from '../../testing/groupFixtures'
import type { GroupCallSnapshot } from '../../types/group-call.types'
import type { GroupPendingAction } from '../../utils/GroupCallSession'
import { playHangupTone } from '../../utils/callSounds'
import { GroupCallState } from '../../utils/groupCallState'

const state = vi.hoisted(() => ({ value: undefined as unknown }))
vi.mock('../../hooks/useGroupCallSession', () => ({ useGroupCallSession: () => state.value }))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ user: { id: '10000000-0000-4000-8000-000000000004' } }),
}))
vi.mock('@/features/conversation/hooks/useConversations', () => ({
  useConversationQuery: () => ({ data: { name: 'Our group' } }),
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      key === 'groupCall.moreParticipants' ? `${options?.count} more participants` : key,
  }),
}))
vi.mock('../../utils/callSounds', () => ({ playConnectedTone: vi.fn(), playHangupTone: vi.fn() }))
vi.mock('@/components/common/UserAvatar', () => ({
  UserAvatar: ({ name }: { name: string }) => <span>{name}</span>,
}))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function renderCall(
  count: number,
  overrides: Partial<GroupCallSnapshot> = {},
  pending: GroupPendingAction = 'none',
  query = '?intent=start&popup=1',
) {
  const roster = Array.from({ length: count }, (_, index) => ({
    ...groupSnapshot().roster[0],
    userId: index === 0 ? ids.me : `40000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    joinAttemptId: `50000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    fullName: `Member ${index + 1}`,
    state: 'JOINED' as const,
  }))
  const call = groupSnapshot({
    roster,
    myState: 'JOINED',
    myJoinAttemptId: roster[0].joinAttemptId,
    status: 'GROUP_ACTIVE',
    joinedCount: count,
    ...overrides,
  })
  const tracks = roster.slice(1).map(() => ({ kind: 'audio', attach: vi.fn(), detach: vi.fn() }))
  const participants = new Map(
    roster.map((member, index) => [
      member.joinAttemptId,
      {
        identity: member.joinAttemptId,
        local: index === 0,
        speaking: false,
        microphoneEnabled: true,
        cameraEnabled: false,
        tracks: index === 0 ? new Map() : new Map([[`audio-${index}`, tracks[index - 1]]]),
      },
    ]),
  )
  const sessionValue = {
    call,
    socketReady: true,
    session: {
      left: false,
      terminal: false,
      error: null as string | null,
      pending,
      mediaState: 'CONNECTED',
      mediaReady: false,
      metadata: { callId: ids.call, joinAttemptId: call.myJoinAttemptId },
      ports: { store: { receivedAt: new Map([[ids.call, Date.now()]]), unavailable: new Set() } },
      reconcile: vi.fn().mockResolvedValue(undefined),
      leave: vi.fn().mockResolvedValue(undefined),
      end: vi.fn(),
      retry: vi.fn(),
      joinAgain: vi.fn(),
    },
    livekit: {
      participants,
      micError: false,
      cameraError: false,
      audioBlocked: false,
      devicePending: false,
      toggle: vi.fn(),
    },
  }
  state.value = sessionValue
  const tree = () => (
    <MemoryRouter initialEntries={[`/call/${ids.conversation}${query}`]}>
      <Routes>
        <Route path="/call/:conversationId" element={<GroupCallScreen />} />
        <Route path="/messages" element={<p>Messages page</p>} />
      </Routes>
    </MemoryRouter>
  )
  const result = render(tree())
  return {
    ...result,
    tracks,
    call,
    session: sessionValue.session,
    livekit: sessionValue.livekit,
    redraw: () => result.rerender(tree()),
  }
}

describe('group call room layout', () => {
  it('keeps the ended popup open until Close is clicked, even with a lost opener and a stale error or request', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('opener', null)
    vi.spyOn(window.history, 'length', 'get').mockReturnValue(3)
    const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    const { session, redraw } = renderCall(2, { status: 'COMPLETED', endReason: 'HOST_ENDED' })
    session.terminal = true
    session.error = 'CALL_STATE_UNCONFIRMED'
    session.pending = 'end'
    redraw()
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(screen.getByText('groupCall.ended')).toBeTruthy()
    expect(closeWindow).not.toHaveBeenCalled()
    const closeButton = screen
      .getAllByRole('button', { name: 'groupCall.close' })
      .at(-1) as HTMLButtonElement
    expect(closeButton.disabled).toBe(false)
    await act(async () => fireEvent.click(closeButton))
    expect(closeWindow).toHaveBeenCalledTimes(1)
    expect(session.leave).not.toHaveBeenCalled()
    expect(session.end).not.toHaveBeenCalled()
  })
  it('closes a legacy popup with no opener and a single history entry', async () => {
    vi.stubGlobal('opener', null)
    vi.spyOn(window.history, 'length', 'get').mockReturnValue(1)
    const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    const { session, redraw } = renderCall(2, { status: 'COMPLETED' }, 'none', '?intent=resume')
    session.terminal = true
    redraw()
    fireEvent.click(screen.getAllByRole('button', { name: 'groupCall.close' }).at(-1)!)
    await waitFor(() => expect(closeWindow).toHaveBeenCalledTimes(1))
  })
  it('returns a regular call tab to messages after ending instead of closing that tab', async () => {
    vi.stubGlobal('opener', null)
    vi.spyOn(window.history, 'length', 'get').mockReturnValue(3)
    const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    const { session, redraw } = renderCall(2, { status: 'COMPLETED' }, 'none', '?intent=resume')
    session.terminal = true
    redraw()
    fireEvent.click(screen.getAllByRole('button', { name: 'groupCall.close' }).at(-1)!)
    expect(await screen.findByText('Messages page')).toBeTruthy()
    expect(closeWindow).not.toHaveBeenCalled()
  })
  it('closes only on click after my departure is confirmed while others keep calling', async () => {
    vi.stubGlobal('opener', null)
    const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    const { session, redraw } = renderCall(3, { myState: 'LEFT' })
    session.left = true
    session.error = 'CALL_STATE_UNCONFIRMED'
    session.pending = 'leave'
    redraw()
    expect(closeWindow).not.toHaveBeenCalled()
    const closeButton = screen
      .getAllByRole('button', { name: 'groupCall.close' })
      .at(-1) as HTMLButtonElement
    expect(closeButton.disabled).toBe(false)
    await act(async () => fireEvent.click(closeButton))
    expect(closeWindow).toHaveBeenCalledTimes(1)
    expect(session.leave).not.toHaveBeenCalled()
  })
  it.each([false, true])(
    'keeps the popup open if leaving cannot be confirmed (local left: %s)',
    async (left) => {
      const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => undefined)
      const { session } = renderCall(2)
      session.left = left
      session.leave.mockImplementation(async () => {
        session.error = 'CALL_STATE_UNCONFIRMED'
      })
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'groupCall.close' })),
      )
      expect(session.leave).toHaveBeenCalledTimes(1)
      expect(closeWindow).not.toHaveBeenCalled()
    },
  )
  it('uses the current terminal state if the call ends while Close is awaiting Leave', async () => {
    const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => undefined)
    const { session } = renderCall(2)
    session.leave.mockImplementation(async () => {
      session.terminal = true
      session.error = 'CALL_STATE_UNCONFIRMED'
    })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'groupCall.close' })))
    expect(closeWindow).toHaveBeenCalledTimes(1)
  })
  it('shows the recipient connected immediately after LiveKit connects while BE still says ACCEPTED', () => {
    const { session, call, redraw } = renderCall(
      2,
      { myState: 'ACCEPTED', status: 'GROUP_INIT' },
      'accept',
    )
    expect(screen.getByText('groupCall.connecting')).toBeTruthy()
    session.mediaReady = true
    redraw()
    expect(screen.getByText('groupCall.active')).toBeTruthy()
    expect(call.myState).toBe('ACCEPTED')
    expect(call.status).toBe('GROUP_INIT')
    expect(session.reconcile).not.toHaveBeenCalled()
    expect(screen.queryByText('groupCall.waitingParticipant')).toBeNull()
  })
  it('keeps the recipient connecting across INVITED and ACCEPTED without a false departure or hangup tone', () => {
    const { call, session, redraw } = renderCall(1, groupSnapshot(), 'accept')
    expect(screen.getByText('groupCall.connecting')).toBeTruthy()
    expect(screen.queryByText('groupCall.left')).toBeNull()
    call.myState = 'ACCEPTED'
    call.myJoinAttemptId = ids.attempt
    call.roster[0].state = 'ACCEPTED'
    call.roster[0].joinAttemptId = ids.attempt
    redraw()
    expect(screen.getByText('groupCall.connecting')).toBeTruthy()
    expect(screen.queryByText('groupCall.left')).toBeNull()
    call.myState = 'JOINED'
    call.status = 'GROUP_ACTIVE'
    call.roster[0].state = 'JOINED'
    session.pending = 'none'
    redraw()
    expect(screen.getByText('groupCall.active')).toBeTruthy()
    expect(screen.queryByText('groupCall.left')).toBeNull()
    expect(playHangupTone).not.toHaveBeenCalled()
    expect(session.leave).not.toHaveBeenCalled()
    expect(session.end).not.toHaveBeenCalled()
  })
  it('still shows the departure state when the viewer has actually left', () => {
    renderCall(1, { myState: 'LEFT' })
    expect(screen.getByText('groupCall.left')).toBeTruthy()
    expect(playHangupTone).toHaveBeenCalledTimes(1)
  })
  it('shows my preview and the waiting tile before Start has returned a snapshot', () => {
    const { session, redraw } = renderCall(1)
    state.value = { ...(state.value as Record<string, unknown>), call: undefined }
    session.pending = 'start'
    redraw()
    const room = screen.getByRole('group', { name: 'groupCall.label' })
    expect(within(room).getAllByRole('article')).toHaveLength(2)
    expect(within(room).getByRole('article', { name: 'groupCall.you' })).toBeTruthy()
    expect(within(room).getByRole('article', { name: 'groupCall.waitingParticipant' })).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.cancel' }))
    expect(session.end).toHaveBeenCalledWith('cancel')
    expect(session.leave).not.toHaveBeenCalled()
  })
  it('gives the initiator an equally sized waiting tile with only microphone and cancel controls', () => {
    const { session, livekit } = renderCall(1, {
      status: 'GROUP_INIT',
      callerId: ids.me,
      hostUserId: ids.me,
    })
    const room = screen.getByRole('group', { name: 'groupCall.label' })
    const tiles = within(room).getAllByRole('article')
    expect(tiles).toHaveLength(2)
    expect(within(room).getByRole('article', { name: 'groupCall.waitingParticipant' })).toBeTruthy()
    expect(tiles.every((tile) => !tile.classList.contains('col-span-2'))).toBe(true)
    expect(screen.getAllByRole('button')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'groupCall.leave' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'groupCall.endEveryone' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.mute' }))
    expect(livekit.toggle).toHaveBeenCalledWith('audio')
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.cancel' }))
    expect(session.end).toHaveBeenCalledWith('cancel')
    expect(session.leave).not.toHaveBeenCalled()
  })
  it('replaces the waiting tile and attaches recipient audio directly from participant-joined', () => {
    const { call, session, tracks, redraw } = renderCall(2, {
      status: 'GROUP_INIT',
      callerId: ids.me,
      hostUserId: ids.me,
    })
    const attempt = call.roster[1].joinAttemptId
    call.roster[1].state = 'INVITED'
    call.roster[1].joinAttemptId = null
    redraw()
    const store = new GroupCallState()
    store.apply(call)
    expect(screen.getByRole('article', { name: 'groupCall.waitingParticipant' })).toBeTruthy()
    expect(screen.queryByRole('article', { name: 'Member 2' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'groupCall.cameraOn' })).toBeNull()
    store.participant(
      {
        kind: 'GROUP',
        callId: call.callId,
        conversationId: call.conversationId,
        userId: call.roster[1].userId,
        joinAttemptId: attempt,
        joinedCount: 2,
        joinedAt: '2026-12-08T10:00:10.000Z',
      },
      'JOINED',
      ids.me,
    )
    state.value = { ...(state.value as Record<string, unknown>), call: store.calls.get(ids.call) }
    redraw()
    expect(screen.queryByRole('article', { name: 'groupCall.waitingParticipant' })).toBeNull()
    expect(screen.getByRole('article', { name: 'Member 2' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'groupCall.cameraOn' })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'groupCall.leave' }).classList.contains('bg-red-500/10'),
    ).toBe(true)
    expect(
      screen
        .getByRole('button', { name: 'groupCall.endEveryone' })
        .classList.contains('bg-red-500'),
    ).toBe(true)
    expect(screen.queryByRole('button', { name: 'groupCall.cancel' })).toBeNull()
    expect(tracks[0].attach).toHaveBeenCalled()
    expect(session.reconcile).not.toHaveBeenCalled()
  })
  it('lets the initiator cancel while Start or room connection is still pending', () => {
    const { session, redraw } = renderCall(1, {
      status: 'GROUP_INIT',
      callerId: ids.me,
      hostUserId: ids.me,
    })
    session.pending = 'start'
    redraw()
    const cancel = screen.getByRole('button', { name: 'groupCall.cancel' }) as HTMLButtonElement
    expect(cancel.disabled).toBe(false)
    fireEvent.click(cancel)
    expect(session.end).toHaveBeenCalledWith('cancel')
    expect(session.leave).not.toHaveBeenCalled()
  })
  it('renders reconnecting text in pulsing yellow without the rounded badge', () => {
    const { call, session, redraw } = renderCall(2)
    call.roster[1].state = 'RECONNECTING'
    session.mediaState = 'RECONNECTING'
    redraw()
    const notices = screen.getAllByText('groupCall.reconnecting')
    expect(notices).toHaveLength(2)
    notices.forEach((notice) => {
      expect(notice.classList.contains('text-amber-300')).toBe(true)
      expect(notice.classList.contains('motion-safe:animate-pulse')).toBe(true)
      expect(notice.className).not.toMatch(/rounded|bg-amber/)
    })
  })
  it.each([
    { count: 1, rows: 1, fullLastRow: true },
    { count: 2, rows: 1, fullLastRow: false },
    { count: 3, rows: 2, fullLastRow: true },
    { count: 4, rows: 2, fullLastRow: false },
    { count: 5, rows: 3, fullLastRow: true },
  ])('fills the room with $count members across $rows rows', ({ count, rows, fullLastRow }) => {
    renderCall(count)
    const room = screen.getByRole('group', { name: 'groupCall.label' })
    const tiles = within(room).getAllByRole('article')
    expect(tiles).toHaveLength(count)
    expect(room.style.gridTemplateRows).toBe(`repeat(${rows}, minmax(0, 1fr))`)
    expect(tiles.at(-1)?.classList.contains('col-span-2')).toBe(fullLastRow)
    expect(screen.queryByText('groupCall.roster')).toBeNull()
  })
  it('shows five individual members and one overflow tile while preserving every remote audio', () => {
    const { container, tracks } = renderCall(7)
    const room = screen.getByRole('group', { name: 'groupCall.label' })
    expect(within(room).getAllByRole('article')).toHaveLength(6)
    expect(within(room).getByText('+2')).toBeTruthy()
    expect(within(room).queryByRole('article', { name: 'Member 6' })).toBeNull()
    const audio = [...container.querySelectorAll('audio')]
    expect(audio).toHaveLength(6)
    tracks.forEach((track) => expect(track.attach).toHaveBeenCalledTimes(1))
    expect(audio.every((element) => !element.muted)).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.speakerOff' }))
    expect(audio.every((element) => element.muted)).toBe(true)
  })
  it('mutes only the selected remote member locally and never offers a speaker button on my tile', () => {
    const { livekit, session } = renderCall(3)
    const mine = screen.getByRole('article', { name: 'Member 1' })
    const second = screen.getByRole('article', { name: 'Member 2' })
    const third = screen.getByRole('article', { name: 'Member 3' })
    expect(within(mine).queryByRole('button')).toBeNull()
    const secondAudio = second.querySelector('audio')!
    const thirdAudio = third.querySelector('audio')!
    fireEvent.click(within(second).getByRole('button', { name: 'groupCall.participantAudioOff' }))
    expect(secondAudio.muted).toBe(true)
    expect(thirdAudio.muted).toBe(false)
    expect(within(second).getByRole('button').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(second).getByRole('button', { name: 'groupCall.participantAudioOn' }))
    expect(secondAudio.muted).toBe(false)
    expect(thirdAudio.muted).toBe(false)
    expect(livekit.toggle).not.toHaveBeenCalled()
    expect(session.leave).not.toHaveBeenCalled()
    expect(session.end).not.toHaveBeenCalled()
  })
  it('makes the global speaker control mute everyone and unmute everyone including individually muted members', () => {
    const { container } = renderCall(7)
    const second = screen.getByRole('article', { name: 'Member 2' })
    fireEvent.click(within(second).getByRole('button'))
    expect(second.querySelector('audio')!.muted).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.speakerOff' }))
    expect([...container.querySelectorAll('audio')].every((audio) => audio.muted)).toBe(true)
    const personal = within(second).getByRole('button') as HTMLButtonElement
    expect(personal.disabled).toBe(true)
    fireEvent.click(personal)
    expect(second.querySelector('audio')!.muted).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.speakerOn' }))
    expect([...container.querySelectorAll('audio')].every((audio) => !audio.muted)).toBe(true)
    expect(personal.disabled).toBe(false)
    expect(personal.getAttribute('aria-pressed')).toBe('false')
  })
  it('keeps a member muted when their tile moves into overflow and when their media attempt changes', () => {
    const { call, livekit, tracks, redraw } = renderCall(7)
    const second = screen.getByRole('article', { name: 'Member 2' })
    fireEvent.click(within(second).getByRole('button'))
    const member = call.roster.splice(1, 1)[0]
    call.roster.push(member)
    redraw()
    expect(screen.queryByRole('article', { name: 'Member 2' })).toBeNull()
    expect((tracks[0].attach.mock.lastCall![0] as HTMLAudioElement).muted).toBe(true)

    const previous = livekit.participants.get(member.joinAttemptId!)!
    const nextTrack = { kind: 'audio', attach: vi.fn(), detach: vi.fn() }
    livekit.participants.delete(member.joinAttemptId!)
    member.joinAttemptId = ids.oldAttempt
    livekit.participants.set(member.joinAttemptId, {
      ...previous,
      identity: member.joinAttemptId,
      tracks: new Map([['new-audio', nextTrack]]),
    })
    call.roster.splice(1, 0, call.roster.pop()!)
    redraw()
    const returned = screen.getByRole('article', { name: 'Member 2' })
    expect(returned.querySelector('audio')!.muted).toBe(true)
    expect(within(returned).getByRole('button').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.speakerOff' }))
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.speakerOn' }))
    expect(returned.querySelector('audio')!.muted).toBe(false)
  })
})
