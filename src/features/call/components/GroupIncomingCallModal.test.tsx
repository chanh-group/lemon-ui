// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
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

describe('GroupIncomingCallModal accessibility', () => {
  it('traps focus while open and restores focus when closed', async () => {
    const { rerender } = render(
      <>
        <button type="button">Open call modal</button>
        {null}
      </>,
    )
    const trigger = screen.getByRole('button', { name: 'Open call modal' })
    trigger.focus()
    expect(document.activeElement).toBe(trigger)
    rerender(
      <>
        <button type="button">Open call modal</button>
        <GroupIncomingCallModal />
      </>,
    )
    const dialog = screen.getByRole('dialog', { name: 'groupCall.incoming' })

    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))

    trigger.focus()
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))

    state.group.incoming = null
    rerender(
      <>
        <button type="button">Open call modal</button>
        <GroupIncomingCallModal />
      </>,
    )
    await waitFor(() => expect(document.activeElement).toBe(trigger))
  })
})
