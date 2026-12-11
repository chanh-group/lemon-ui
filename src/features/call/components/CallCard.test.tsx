// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CallMessageDetails, ChatMessage } from '@/features/messaging/types/message.types'
import { CallCard } from './CallCard'
import { groupSnapshot } from '../testing/groupFixtures'

const startCall = vi.fn()
const onDeleteForMe = vi.fn()
const onReact = vi.fn()
vi.mock('@/features/call/context/CallContext', () => ({ useCall: () => ({ startCall }) }))
vi.mock('@/components/common/UserAvatar', () => ({ UserAvatar: () => <span /> }))
vi.mock('react-i18next', () => ({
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
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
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
    expect(chip.getAttribute('aria-pressed')).toBe('true')
    expect(chip.textContent).toBe('❤️2')
    fireEvent.click(chip)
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
    expect(container.querySelector('[data-message-id]')?.className).toContain('justify-end')
    rerender(
      <CallCard message={{ ...message, fromMe: false }} peerName="Alice" currentUserId="peer" />,
    )
    expect(container.querySelector('[data-message-id]')?.className).toContain('justify-start')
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
