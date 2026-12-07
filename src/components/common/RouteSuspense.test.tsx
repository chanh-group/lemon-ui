// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { lazy } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouteSuspense } from './RouteSuspense'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('RouteSuspense', () => {
  it('renders the loading fallback while a lazy component is suspended', () => {
    const NeverResolved = lazy(() => new Promise<never>(() => {}))

    render(
      <RouteSuspense>
        <NeverResolved />
      </RouteSuspense>,
    )

    expect(screen.getByRole('status', { name: 'common.loading' })).toBeDefined()
  })

  it('delegates retry to route recovery when a lazy import rejects', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const loader = vi
      .fn()
      .mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'))
    const FailedRoute = lazy(loader)
    const onError = vi.fn()
    const onRetry = vi.fn()
    render(
      <RouteSuspense onError={onError} onRetry={onRetry}>
        <FailedRoute />
      </RouteSuspense>,
    )

    expect(await screen.findByRole('alert')).toBeDefined()
    expect(screen.getByText('common.errorTitle')).toBeDefined()
    expect(screen.getByText('common.errorMessage')).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(onError).toHaveBeenCalledOnce()
    expect(onRetry).toHaveBeenCalledOnce()
    expect(loader).toHaveBeenCalledOnce()
  })

  it('clears the error on route change and preserves a healthy subtree on later changes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const FailedRoute = lazy(() => Promise.reject(new TypeError('Failed chunk')))
    const healthy = <input aria-label="Draft" defaultValue="" />
    const { rerender } = render(
      <RouteSuspense resetKey="broken">
        <FailedRoute />
      </RouteSuspense>,
    )
    await screen.findByRole('alert')

    rerender(<RouteSuspense resetKey="messages">{healthy}</RouteSuspense>)
    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Draft' })
    fireEvent.change(input, { target: { value: 'Unsent message' } })
    expect(screen.queryByRole('alert')).toBeNull()

    rerender(<RouteSuspense resetKey="conversation">{healthy}</RouteSuspense>)
    expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(input)
    expect(input.value).toBe('Unsent message')
  })
})
