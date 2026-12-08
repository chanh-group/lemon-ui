// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TextStoryEditor } from './TextStoryEditor'
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
afterEach(cleanup)
describe('text story draft editor', () => {
  it('renders the current draft and reports edits without submitting', () => {
    const onTextChange = vi.fn()
    const onShare = vi.fn()
    render(
      <TextStoryEditor
        text="draft"
        onTextChange={onTextChange}
        onShare={onShare}
        onDiscard={vi.fn()}
        isSharing={false}
      />,
    )
    const input = screen.getByRole('textbox')
    expect((input as HTMLTextAreaElement).value).toBe('draft')
    fireEvent.change(input, { target: { value: 'updated draft' } })
    expect(onTextChange).toHaveBeenCalledWith('updated draft')
    expect(onShare).not.toHaveBeenCalled()
  })

  it('moves text with keyboard arrows, resets to center, and includes encoded position on share', () => {
    const onShare = vi.fn()
    render(
      <TextStoryEditor
        text="Hello world"
        onTextChange={vi.fn()}
        onShare={onShare}
        onDiscard={vi.fn()}
        isSharing={false}
      />,
    )

    const handle = screen.getByRole('button', { name: 'chat.storyMoveText' })
    const box = screen.getByTestId('story-text-box')
    expect(box.style.left).toBe('50%')
    expect(box.style.top).toBe('50%')

    fireEvent.keyDown(handle, { key: 'ArrowUp', shiftKey: true })
    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true })
    expect(box.style.left).toBe('45%')
    expect(box.style.top).toBe('45%')
    expect(box.style.transform).toBe('translate(-45%, -45%)')

    for (let i = 0; i < 10; i++) {
      fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true })
    }
    expect(box.style.left).toBe('0%')
    expect(box.style.transform).toBe('translate(-0%, -45%)')

    fireEvent.click(screen.getByRole('button', { name: 'chat.shareStory' }))
    expect(onShare).toHaveBeenCalledWith({
      text: 'Hello world',
      background: expect.stringContaining('|pos:0,45'),
    })

    fireEvent.click(screen.getByRole('button', { name: 'chat.storyResetTextPosition' }))
    expect(box.style.left).toBe('50%')
    expect(box.style.top).toBe('50%')
    expect(box.style.transform).toBe('translate(-50%, -50%)')
  })
})
