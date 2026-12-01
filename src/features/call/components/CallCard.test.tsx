// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatMessage } from '@/features/messaging/types/message.types'
import { CallCard } from './CallCard'

const startCall = vi.fn()
const onDeleteForMe = vi.fn()
vi.mock('@/features/call/context/CallContext', () => ({ useCall: () => ({ startCall }) }))
vi.mock('@/components/common/UserAvatar', () => ({ UserAvatar: () => <span /> }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { name?: string }) =>
      key === 'chat.callBack' ? `Call back ${options?.name}` : key,
  }),
}))

const message: ChatMessage = {
  id: 'event-1',
  kind: 'call',
  fromMe: true,
  time: '10:01',
  createdAt: '2026-11-30T10:01:00Z',
  call: {
    id: 'call-1',
    callerId: 'me',
    calleeId: 'peer',
    media: 'VIDEO',
    status: 'COMPLETED',
    startedAt: '2026-11-30T10:00:00Z',
    answeredAt: '2026-11-30T10:00:10Z',
    endedAt: '2026-11-30T10:01:00Z',
    endReason: 'NORMAL',
    durationSecs: 50,
  },
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('CallCard', () => {
  it('shows a viewer-specific result and calls back using the stored media and conversation ID', () => {
    render(
      <CallCard
        message={message}
        conversationId="conversation-1"
        currentUserId="me"
        peerName="Alice"
        peerAvatar="alice.png"
        onDeleteForMe={onDeleteForMe}
      />,
    )
    expect(screen.getByText('chat.callVideoLabel')).toBeDefined()
    expect(screen.getByText(/chat.callAnsweredHistory/)).toBeDefined()
    expect(screen.getByText(/0:50/)).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Call back Alice' }))
    expect(startCall).toHaveBeenCalledWith({
      conversationId: 'conversation-1',
      media: 'video',
      peerName: 'Alice',
      peerAvatar: 'alice.png',
    })
    fireEvent.click(screen.getByRole('button', { name: 'chat.deleteForMe' }))
    expect(onDeleteForMe).toHaveBeenCalledWith('event-1')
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
