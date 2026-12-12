// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StoryAudienceSelector } from './StoryAudienceSelector'
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
afterEach(cleanup)
describe('story audience selector', () => {
  it('clears prior selections when audience mode changes', () => {
    const change = vi.fn()
    render(
      <StoryAudienceSelector
        mode="CUSTOM"
        selected={['u1']}
        friends={[{ id: 'u1', name: 'An', username: 'an' }]}
        loading={false}
        error={false}
        onChange={change}
      />,
    )
    fireEvent.keyDown(screen.getByRole('button', { name: /chat.storyAudienceLabel/ }), {
      key: 'ArrowDown',
    })
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'chat.storyAudienceExcept' }))
    expect(change).toHaveBeenCalledWith('EXCLUDE', [])
  })
  it('sends selected friend ids', () => {
    const change = vi.fn()
    render(
      <StoryAudienceSelector
        mode="CUSTOM"
        selected={[]}
        friends={[{ id: 'u1', name: 'An', username: 'an' }]}
        loading={false}
        error={false}
        onChange={change}
      />,
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'An' }))
    expect(change).toHaveBeenCalledWith('CUSTOM', ['u1'])
  })
  it('disables all audience controls while a story is being shared', () => {
    render(
      <StoryAudienceSelector
        mode="CUSTOM"
        selected={['u1']}
        friends={[{ id: 'u1', name: 'An', username: 'an' }]}
        loading={false}
        error={false}
        disabled
        onChange={vi.fn()}
      />,
    )
    expect(
      screen.getByRole('button', { name: /chat.storyAudienceLabel/ }).closest('fieldset')?.disabled,
    ).toBe(true)
    expect(screen.getByRole('checkbox', { name: 'An' }).closest('fieldset')?.disabled).toBe(true)
    expect(
      (screen.getByRole('button', { name: /chat.storyAudienceLabel/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    expect((screen.getByRole('checkbox', { name: 'An' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it('offers a retry button when loading friends fails', () => {
    const onRetry = vi.fn()
    render(
      <StoryAudienceSelector
        mode="CUSTOM"
        selected={[]}
        friends={[]}
        loading={false}
        error={true}
        onRetry={onRetry}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain('common.errorMessage')
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})

it('removes only the unchecked friend and keeps the audience mode', () => {
  const change = vi.fn()
  render(
    <StoryAudienceSelector
      mode="EXCLUDE"
      selected={['u1', 'u2']}
      friends={[
        { id: 'u1', name: 'An', username: 'an' },
        { id: 'u2', name: 'Binh', username: 'binh' },
      ]}
      loading={false}
      error={false}
      onChange={change}
    />,
  )
  fireEvent.click(screen.getByRole('checkbox', { name: 'An' }))
  expect(change).toHaveBeenCalledWith('EXCLUDE', ['u2'])
})

it('keeps selections when the already active audience option is chosen', () => {
  const change = vi.fn()
  render(
    <StoryAudienceSelector
      mode="CUSTOM"
      selected={['u1']}
      friends={[]}
      loading={false}
      error={false}
      onChange={change}
    />,
  )
  fireEvent.keyDown(screen.getByRole('button', { name: /chat.storyAudienceLabel/ }), {
    key: 'ArrowDown',
  })
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'chat.storyAudienceOnly' }))
  expect(change).not.toHaveBeenCalled()
})

it('blocks portal menu actions if sharing starts while the menu is open', () => {
  const change = vi.fn()
  const props = {
    mode: 'CUSTOM' as const,
    selected: ['u1'],
    friends: [],
    loading: false,
    error: false,
    onChange: change,
  }
  const { rerender } = render(<StoryAudienceSelector {...props} />)
  fireEvent.keyDown(screen.getByRole('button', { name: /chat.storyAudienceLabel/ }), {
    key: 'ArrowDown',
  })
  rerender(<StoryAudienceSelector {...props} disabled />)
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'chat.storyAudienceExcept' }))
  expect(change).not.toHaveBeenCalled()
})
