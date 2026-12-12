// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MessageReactionChips } from './MessageReactionChips'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count: number }) => (options ? `${key}: ${options.count}` : key),
  }),
}))

afterEach(cleanup)

const reactions = [
  { emoji: '😆', count: 1, userIds: ['latest'] },
  { emoji: '👍', count: 2, userIds: ['a', 'b'] },
  { emoji: '❤️', count: 4, userIds: ['me', 'c', 'd', 'e'] },
]

describe('MessageReactionChips', () => {
  it('shows the first two distinct emoji in BE order and sums all groups', () => {
    render(<MessageReactionChips reactions={reactions} currentUserId="me" />)
    const pill = screen.getByRole('button', { name: 'chat.reactionSummary: 7' })
    expect(pill.textContent).toBe('😆👍7')
    expect(pill.textContent).not.toContain('❤️')
    expect(pill.className).toContain('border-primary/80')
  })

  it('opens all emoji counts, including a hidden own reaction, and reuses the reaction handler', () => {
    const select = vi.fn(),
      parentClick = vi.fn()
    render(
      <div onClick={parentClick}>
        <MessageReactionChips reactions={reactions} currentUserId="me" onSelect={select} />
      </div>,
    )
    fireEvent.keyDown(screen.getByRole('button'), { key: 'Enter' })
    expect(screen.getAllByRole('menuitemcheckbox')).toHaveLength(3)
    const own = screen.getByRole('menuitemcheckbox', { name: /❤️.*4/ })
    expect(own.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(own)
    expect(select).toHaveBeenCalledExactlyOnceWith('❤️')
    expect(parentClick).not.toHaveBeenCalled()
  })

  it('updates the pill when BE changes the order or removes the most recent emoji', () => {
    const { rerender } = render(<MessageReactionChips reactions={reactions} />)
    rerender(<MessageReactionChips reactions={[reactions[2], reactions[1]]} />)
    expect(screen.getByRole('button').textContent).toBe('❤️👍6')
    rerender(<MessageReactionChips reactions={[reactions[0]]} />)
    expect(screen.getByRole('button').textContent).toBe('😆1')
    rerender(<MessageReactionChips reactions={[]} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('disables the summary during a pending operation', () => {
    render(<MessageReactionChips reactions={reactions} disabled />)
    expect(screen.getByRole('button').hasAttribute('disabled')).toBe(true)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('allows viewing all counts without enabling reaction changes in a read-only row', () => {
    render(<MessageReactionChips reactions={reactions} />)
    fireEvent.keyDown(screen.getByRole('button'), { key: 'Enter' })
    for (const item of screen.getAllByRole('menuitemcheckbox')) {
      expect(item.getAttribute('aria-disabled')).toBe('true')
    }
  })
})

it.each([
  ['start', 'justify-start'],
  ['end', 'justify-end'],
] as const)('anchors %s reactions to the matching bubble edge', (align, expected) => {
  const { container } = render(<MessageReactionChips align={align} reactions={reactions} />)
  expect(container.querySelector('.absolute')?.classList.contains(expected)).toBe(true)
})
