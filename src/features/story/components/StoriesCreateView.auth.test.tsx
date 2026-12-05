// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StoryAccountGate } from './StoryAccountGate'

const { useMe } = vi.hoisted(() => ({ useMe: vi.fn() }))
vi.mock('@/features/auth/api', () => ({ useMe }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/common/Loading', () => ({
  Loading: ({ label }: { label: string }) => <div role="status">{label}</div>,
}))
vi.mock('@/components/common/ErrorState', () => ({
  ErrorState: ({ onRetry }: { onRetry: () => void }) => (
    <button onClick={onRetry}>common.retry</button>
  ),
}))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('story creation account loading', () => {
  it('does not expose the editor before the account is loaded', () => {
    useMe.mockReturnValue({ data: undefined, isError: false, refetch: vi.fn() })
    render(<StoryAccountGate>{() => <textarea />}</StoryAccountGate>)
    expect(screen.getByRole('status').textContent).toContain('common.loading')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('offers a retry if loading the account fails', () => {
    const refetch = vi.fn()
    useMe.mockReturnValue({ data: undefined, isError: true, refetch })
    render(<StoryAccountGate>{() => <textarea />}</StoryAccountGate>)
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(refetch).toHaveBeenCalledOnce()
  })

  it('opens the editor after the account loads', () => {
    useMe.mockReturnValue({ data: { id: 'account-1' }, isError: false, refetch: vi.fn() })
    render(<StoryAccountGate>{() => <textarea />}</StoryAccountGate>)
    expect(screen.getByRole('textbox')).toBeTruthy()
  })
})
