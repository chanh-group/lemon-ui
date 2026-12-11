// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CallMessageDetails, ChatMessage } from '@/features/messaging/types/message.types'
import { CallCard } from './CallCard'
import { groupSnapshot } from '../testing/groupFixtures'
import { groupCallSummarySchema } from '../types/group-call.types'
import type { GroupCallContextValue } from '../context/group-call-context'
import { GroupCallState } from '../utils/groupCallState'

const startCall = vi.fn()
const onDeleteForMe = vi.fn()
const onReact = vi.fn()
const groupContext = vi.hoisted(() => ({ value: null as GroupCallContextValue | null }))
vi.mock('../context/group-call-context', () => ({ useOptionalGroupCall: () => groupContext.value }))
vi.mock('@/features/call/context/CallContext', () => ({ useCall: () => ({ startCall }) }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal()),
  useTranslation: () => ({
    t: (key: string, options?: { name?: string }) =>
      key === 'chat.callBack' ? `Call back ${options?.name}` : key,
  }),
}))

const call: CallMessageDetails = {
  id: 'call-1',
  callerId: 'me',
  calleeId: 'peer',
  media: 'VIDEO',
  status: 'COMPLETED',
  startedAt: '2026-11-30T10:00:00Z',
  answeredAt: '2026-11-30T10:00:10Z',
  endedAt: '2026-11-30T10:01:00Z',
  endReason: 'NORMAL',
  durationSecs: 42,
}

const message: ChatMessage = {
  id: 'event-1',
  kind: 'call',
  fromMe: true,
  time: '10:01',
  createdAt: '2026-11-30T10:01:00Z',
  call,
}

afterEach(() => {
  groupContext.value = null
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

function groupCall(
  overrides: Partial<Extract<CallMessageDetails, { kind: 'GROUP' }>> = {},
): CallMessageDetails {
  const {
    callId,
    conversationId: _conversationId,
    ...summary
  } = groupCallSummarySchema.parse(groupSnapshot())
  return { ...summary, id: callId, calleeId: null, ...overrides }
}

function groupProvider() {
  const open = vi.fn(() => true)
  groupContext.value = {
    store: new GroupCallState(),
    revision: 0,
    sync: vi.fn(),
    invalidate: vi.fn(),
    syncError: null,
    incoming: null,
    pending: null,
    open,
    reject: vi.fn(),
  }
  return open
}

describe('Group CallCard shares the direct presentation', () => {
  it.each(['GROUP_INIT', 'GROUP_ACTIVE'] as const)(
    'keeps an open %s card neutral instead of presenting it as ended',
    (status) => {
      render(
        <CallCard
          message={{
            ...message,
            call: groupCall({
              status,
              answeredAt: call.answeredAt,
              durationSecs: 42,
              joinedCount: 3,
            }),
          }}
          peerName="Team"
          currentUserId="me"
        />,
      )
      expect(screen.getByText('groupCall.banner').className).toContain('text-muted-foreground')
      expect(screen.queryByText('00:42')).toBeNull()
      expect(screen.queryByText('groupCall.ended')).toBeNull()
    },
  )

  it('keeps the group reaction/delete menu on the message handlers without starting a call', () => {
    const open = groupProvider()
    render(
      <CallCard
        message={{ ...message, call: groupCall() }}
        peerName="Team"
        currentUserId="me"
        conversationId="group"
        onReact={onReact}
        onDeleteForMe={onDeleteForMe}
      />,
    )
    fireEvent.keyDown(screen.getByRole('button', { name: 'chat.addReaction' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: '👍' }))
    expect(onReact).toHaveBeenCalledWith(message.id, '👍')
    fireEvent.keyDown(screen.getByRole('button', { name: 'chat.moreOptions' }), { key: 'Enter' })
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1)
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'chat.deleteForMe' }))
    expect(onDeleteForMe).toHaveBeenCalledWith(message.id)
    expect(open).not.toHaveBeenCalled()
    expect(startCall).not.toHaveBeenCalled()
  })

  it.each([0, 36, 3661])(
    'shows only the connected duration (%i seconds) without requiring a roster',
    (seconds) => {
      render(
        <CallCard
          message={{
            ...message,
            call: groupCall({
              status: 'COMPLETED',
              answeredAt: call.answeredAt,
              durationSecs: seconds,
            }),
          }}
          peerName="Team"
          currentUserId="me"
        />,
      )
      const duration = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
      expect(screen.getByText(duration).className).toContain('text-brand-ink')
      expect(screen.queryByText('groupCall.ended')).toBeNull()
    },
  )

  it.each([
    ['CANCELLED_BEFORE_ACTIVE', 'chat.callCancelledHistory'],
    ['NO_ANSWER_TIMEOUT', 'chat.callNoAnswerHistory'],
    ['SYSTEM_FAILURE', 'chat.callFailedHistory'],
  ] as const)('uses the group-wide outcome for %s', (endReason, label) => {
    render(
      <CallCard
        message={{ ...message, call: groupCall({ status: 'COMPLETED', endReason }) }}
        peerName="Team"
        currentUserId="me"
      />,
    )
    expect(screen.getByText(label).className).toContain('text-red-700')
    expect(screen.queryByText('chat.missedCall')).toBeNull()
  })

  it('keeps an unfamiliar terminal outcome neutral instead of claiming a personal missed call', () => {
    render(
      <CallCard
        message={{
          ...message,
          call: groupCall({ status: 'COMPLETED', endReason: 'GROUP_DISBANDED' }),
        }}
        peerName="Team"
        currentUserId="me"
      />,
    )
    expect(screen.getByText('groupCall.ended').className).toContain('text-muted-foreground')
    expect(screen.queryByText('chat.missedCall')).toBeNull()
  })

  it('joins an open group and starts a new call from an ended card through the same provider', () => {
    const open = groupProvider()
    const active = groupCall()
    const { rerender } = render(
      <CallCard
        message={{ ...message, call: active }}
        peerName="Team"
        currentUserId="me"
        conversationId="group"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.join' }))
    expect(open).toHaveBeenLastCalledWith('group', 'video', 'join', active.id)
    rerender(
      <CallCard
        message={{ ...message, call: groupCall({ status: 'COMPLETED' }) }}
        peerName="Team"
        currentUserId="me"
        conversationId="group"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Call back Team' }))
    expect(open).toHaveBeenLastCalledWith('group', 'video', 'start', undefined)
    expect(startCall).not.toHaveBeenCalled()
  })

  it('returns to the existing group when the BE snapshot says already participating', () => {
    const open = groupProvider()
    const snapshot = groupSnapshot({ joinEligibility: 'ALREADY_PARTICIPATING', myState: 'JOINED' })
    groupContext.value!.store.calls.set(snapshot.id, snapshot)
    render(
      <CallCard
        message={{ ...message, call: groupCall() }}
        peerName="Team"
        currentUserId="me"
        conversationId="group"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.return' }))
    expect(open).toHaveBeenCalledWith('group', 'video', 'join', snapshot.id)
  })

  it('disables a group action without a provider and while removing the card', () => {
    const { rerender } = render(
      <CallCard
        message={{ ...message, call: groupCall() }}
        peerName="Team"
        currentUserId="me"
        conversationId="group"
      />,
    )
    expect(screen.getByRole('button', { name: 'groupCall.join' }).hasAttribute('disabled')).toBe(
      true,
    )
    const open = groupProvider()
    rerender(
      <CallCard
        message={{ ...message, call: groupCall() }}
        peerName="Team"
        currentUserId="me"
        conversationId="group"
        pending
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'groupCall.join' }))
    expect(open).not.toHaveBeenCalled()
  })

  it('renders the actual group sender initials rather than the group identity', () => {
    const { container } = render(
      <CallCard
        message={{
          ...message,
          fromMe: false,
          sender: 'An Tran',
          senderAvatarUrl: null,
          call: groupCall(),
        }}
        peerName="Different Team"
        peerAvatar="group.png"
        currentUserId="me"
      />,
    )
    expect(container.querySelector('[data-slot=avatar-fallback]')?.textContent).toBe('AT')
    expect(screen.getByText('An Tran')).toBeTruthy()
    expect(screen.getByText('An Tran').closest('[data-message-bubble]')).toBeNull()
    expect(container.querySelector('[data-message-bubble]')?.textContent).not.toContain('An Tran')
  })

  it.each([false, true])(
    'keeps the group sender label hidden on outgoing cards (group=%s)',
    (isGroup) => {
      render(
        <CallCard
          message={{ ...message, sender: 'An Tran', call: isGroup ? groupCall() : call }}
          peerName="Peer"
          currentUserId="me"
        />,
      )
      expect(screen.queryByText('An Tran')).toBeNull()
    },
  )
})

describe('CallCard', () => {
  it('shows only the connected duration and calls back using the stored media and conversation ID', () => {
    render(
      <CallCard
        message={message}
        conversationId="conversation-1"
        currentUserId="me"
        peerName="Alice"
        peerAvatar="alice.png"
      />,
    )
    expect(screen.getByText('chat.callVideoLabel').className).toContain('text-foreground')
    expect(screen.getByText('00:42').className).toContain('text-brand-ink')
    expect(screen.queryByText('chat.callAnsweredHistory')).toBeNull()
    expect(screen.getByText('chat.callDuration').className).toBe('sr-only')
    fireEvent.click(screen.getByRole('button', { name: 'Call back Alice' }))
    expect(startCall).toHaveBeenCalledWith({
      conversationId: 'conversation-1',
      media: 'video',
      peerName: 'Alice',
      peerAvatar: 'alice.png',
    })
  })

  it('renders zero duration and calls back with voice for a voice marker', () => {
    render(
      <CallCard
        message={{ ...message, call: { ...call, media: 'VOICE', durationSecs: 0 } }}
        conversationId="conversation-1"
        currentUserId="me"
        peerName="Alice"
      />,
    )
    expect(screen.getByText('chat.callVoiceLabel')).toBeDefined()
    expect(screen.getByText('00:00')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Call back Alice' }))
    expect(startCall).toHaveBeenCalledWith(expect.objectContaining({ media: 'voice' }))
  })

  it.each([
    ['MISSED', false, 'chat.missedCall'],
    ['MISSED', true, 'chat.callNoAnswerHistory'],
    ['CANCELLED', true, 'chat.callCancelledHistory'],
    ['CANCELLED', false, 'chat.missedCall'],
    ['REJECTED', true, 'chat.callRejectedHistory'],
    ['FAILED', true, 'chat.callFailedHistory'],
  ] as const)('renders %s with the appropriate failure label (%s)', (status, fromMe, label) => {
    render(
      <CallCard
        message={{ ...message, fromMe, call: { ...call, status, answeredAt: null } }}
        currentUserId={fromMe ? 'me' : 'peer'}
        peerName="Alice"
      />,
    )
    expect(screen.getByText('chat.callVideoLabel').className).toContain('text-foreground')
    expect(screen.getByText('chat.callVideoLabel').className).not.toContain('text-red-700')
    expect(screen.getByText(label).className).toContain('text-red-700')
    expect(screen.queryByText('chat.callDuration')).toBeNull()
  })

  it.each([true, false])('offers exactly Delete for me in the menu (fromMe=%s)', (fromMe) => {
    render(
      <CallCard
        message={{ ...message, fromMe }}
        conversationId="conversation-1"
        currentUserId={fromMe ? 'me' : 'peer'}
        peerName="Alice"
        onReact={onReact}
        onDeleteForMe={onDeleteForMe}
      />,
    )
    const trigger = screen.getByRole('button', { name: 'chat.moreOptions' })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    const menu = screen.getByRole('menu')
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(1)
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'chat.deleteForMe' }))
    expect(onDeleteForMe).toHaveBeenCalledExactlyOnceWith('event-1')
    expect(startCall).not.toHaveBeenCalled()
  })

  it('routes the reaction picker and existing chips through the same handler', () => {
    render(
      <CallCard
        message={{ ...message, reactions: [{ emoji: '❤️', count: 2, userIds: ['me', 'peer'] }] }}
        conversationId="conversation-1"
        currentUserId="me"
        peerName="Alice"
        onReact={onReact}
      />,
    )
    const chip = within(screen.getByRole('group', { name: 'chat.reactions' })).getByRole('button')
    expect(chip.textContent).toBe('❤️2')
    fireEvent.keyDown(chip, { key: 'Enter' })
    const selected = screen.getByRole('menuitemcheckbox', { name: /❤️/ })
    expect(selected.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(selected)
    fireEvent.keyDown(screen.getByRole('button', { name: 'chat.addReaction' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: '👍' }))
    expect(onReact.mock.calls).toEqual([
      ['event-1', '❤️'],
      ['event-1', '👍'],
    ])
    expect(startCall).not.toHaveBeenCalled()
  })

  it('reveals card actions after a touch hold and cancels the hold on scroll', () => {
    vi.useFakeTimers()
    render(<CallCard message={message} peerName="Alice" onDeleteForMe={onDeleteForMe} />)
    const label = screen.getByText('chat.callVideoLabel')
    const pill = screen.getByRole('button', { name: 'chat.moreOptions' }).parentElement
    fireEvent.touchStart(label)
    fireEvent.touchMove(label)
    act(() => vi.advanceTimersByTime(350))
    expect(pill?.className).toContain('pointer-events-none')
    fireEvent.touchStart(label)
    act(() => vi.advanceTimersByTime(350))
    expect(pill?.className).not.toContain('pointer-events-none')
  })

  it('does not offer callback when the referenced call cannot be loaded', () => {
    render(
      <CallCard
        message={{ ...message, call: undefined }}
        conversationId="conversation-1"
        currentUserId="me"
        peerName="Alice"
        pending
      />,
    )
    expect(screen.getByText('chat.callUnavailable')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Call back Alice' }).hasAttribute('disabled')).toBe(
      true,
    )
  })

  it('aligns outgoing calls to the right and incoming calls to the left', () => {
    const { container, rerender } = render(
      <CallCard message={message} peerName="Alice" currentUserId="me" />,
    )
    expect(container.querySelector('[data-message-id]')?.lastElementChild?.className).toContain(
      'justify-end',
    )
    rerender(
      <CallCard message={{ ...message, fromMe: false }} peerName="Alice" currentUserId="peer" />,
    )
    expect(container.querySelector('[data-message-id]')?.lastElementChild?.className).toContain(
      'justify-start',
    )
  })
})

it('disables direct callback when the conversation capability denies contact', () => {
  render(
    <CallCard
      message={message}
      conversationId="conversation"
      currentUserId="me"
      peerName="Alice"
      canCall={false}
    />,
  )
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Call back Alice' })
  expect(button.disabled).toBe(true)
  fireEvent.click(button)
  expect(startCall).not.toHaveBeenCalled()
})

it('keeps group callback available independently of direct contact capability', () => {
  groupProvider()
  render(
    <CallCard
      message={{ ...message, call: groupSnapshot() }}
      conversationId="group"
      currentUserId="me"
      canCall={false}
    />,
  )
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'groupCall.join' }).disabled).toBe(
    false,
  )
})
