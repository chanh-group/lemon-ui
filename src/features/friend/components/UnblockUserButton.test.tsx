// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UnblockUserButton } from './UnblockUserButton'
const mocks = vi.hoisted(() => ({ mutate: vi.fn(), pending: false }))
vi.mock('../hooks/useRelationships', () => ({
  useUnblockUser: () => ({ mutate: mocks.mutate, isPending: mocks.pending }),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
afterEach(() => {
  cleanup()
  mocks.mutate.mockReset()
  mocks.pending = false
})
describe('UnblockUserButton', () => {
  it('confirms with the exact block ID the user reviewed', () => {
    render(<UnblockUserButton userId="peer" blockId="original" name="Peer" />)
    fireEvent.click(screen.getByRole('button'))
    expect(screen.getByText('chat.unblockConfirmDescription')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'common.cancel' })).toBeNull()
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'chat.cancel' }),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'common.cancel' })).toBeNull()
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'chat.cancel' }),
    ).toBeTruthy()
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'chat.unblockAction' }),
    )
    expect(mocks.mutate).toHaveBeenCalledWith(
      { userId: 'peer', expectedBlockId: 'original' },
      expect.any(Object),
    )
  })
  it('requires a fresh confirmation if another device replaces the block while the dialog is open', () => {
    const { rerender } = render(<UnblockUserButton userId="peer" blockId="original" name="Peer" />)
    fireEvent.click(screen.getByRole('button'))
    rerender(<UnblockUserButton userId="peer" blockId="new" name="Peer" />)
    expect(screen.getByRole('alert').textContent).toBe('chat.blockChanged')
    const confirm = within(screen.getByRole('dialog')).getByRole('button', {
      name: 'chat.unblockAction',
    })
    expect(confirm.hasAttribute('disabled')).toBe(true)
    fireEvent.click(confirm)
    expect(mocks.mutate).not.toHaveBeenCalled()
  })
})
