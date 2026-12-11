// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GroupIncomingCallModal } from './GroupIncomingCallModal'

const state = vi.hoisted(() => ({
  group: {
    incoming: {
      callId: 'call-1',
      conversationId: 'conversation-1',
      ringExpiresAt: new Date(Date.now() + 60_000).toISOString(),
      caller: { fullName: 'Caller', username: 'caller' },
      media: 'VOICE',
    } as {
      callId: string
      conversationId: string
      ringExpiresAt: string
      caller: { fullName: string; username: string }
      media: string
    } | null,
    pending: null,
    sync: vi.fn().mockResolvedValue(undefined),
    syncError: null,
    reject: vi.fn().mockResolvedValue(undefined),
    open: vi.fn(),
  },
}))

vi.mock('../context/group-call-context', () => ({
  useOptionalGroupCall: () => state.group,
}))
vi.mock('@/features/conversation/hooks/useConversations', () => ({
  useConversationQuery: () => ({ data: { name: 'Group', avatarUrl: null } }),
}))
vi.mock('@/components/common/UserAvatar', () => ({
  UserAvatar: ({ name }: { name: string }) => <span>{name}</span>,
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

afterEach(() => {
  cleanup()
  state.group.incoming = {
    callId: 'call-1',
    conversationId: 'conversation-1',
    ringExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    caller: { fullName: 'Caller', username: 'caller' },
    media: 'VOICE',
  }
  vi.clearAllMocks()
})

describe('GroupIncomingCallModal keyboard focus', () => {
  it('leaves focus unchanged on open and allows focusing outside the modal', () => {
    const content = () => (
      <>
        <input aria-label="Chat message" />
        <button type="button">Outside modal</button>
        <GroupIncomingCallModal />
      </>
    )
    const { rerender } = render(
      <>
        <input aria-label="Chat message" />
        <button type="button">Outside modal</button>
      </>,
    )
    const chatInput = screen.getByRole('textbox', { name: 'Chat message' })
    const outsideButton = screen.getByRole('button', { name: 'Outside modal' })
    chatInput.focus()
    rerender(content())
    const dialog = screen.getByRole('dialog', { name: 'groupCall.incoming' })
    expect(document.activeElement).toBe(chatInput)
    screen.getByRole('button', { name: 'chat.callDecline' }).focus()
    expect(dialog.contains(document.activeElement)).toBe(true)
    outsideButton.focus()
    expect(document.activeElement).toBe(outsideButton)
    state.group.incoming = null
    rerender(content())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(outsideButton)
  })
})
