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
    expect(box.getAttribute('data-pos-x')).toBe('50')
    expect(box.getAttribute('data-pos-y')).toBe('50')

    fireEvent.keyDown(handle, { key: 'ArrowUp', shiftKey: true })
    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true })
    expect(box.getAttribute('data-pos-x')).toBe('45')
    expect(box.getAttribute('data-pos-y')).toBe('45')

    for (let i = 0; i < 10; i++) {
      fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true })
    }
    expect(box.getAttribute('data-pos-x')).toBe('0')

    fireEvent.click(screen.getByRole('button', { name: 'chat.shareStory' }))
    expect(onShare).toHaveBeenCalledWith({
      text: 'Hello world',
      background: expect.stringContaining('|pos:0,45'),
    })

    fireEvent.click(screen.getByRole('button', { name: 'chat.storyResetTextPosition' }))
    expect(box.getAttribute('data-pos-x')).toBe('50')
    expect(box.getAttribute('data-pos-y')).toBe('50')
  })

  it('can still drag a full-width text block away from the left edge when travelW is 0', () => {
    const onPositionChange = vi.fn()
    render(
      <TextStoryEditor
        text="A very long multi-line story text that spans the full safe width"
        onTextChange={vi.fn()}
        onShare={vi.fn()}
        onDiscard={vi.fn()}
        isSharing={false}
        position={{ x: 0, y: 50 }}
        onPositionChange={onPositionChange}
      />,
    )

    const handle = screen.getByRole('button', { name: 'chat.storyMoveText' })
    const box = screen.getByTestId('story-text-box')
    const safeArea = box.parentElement!

    vi.spyOn(safeArea, 'getBoundingClientRect').mockReturnValue({
      width: 300,
      height: 500,
      top: 0,
      left: 0,
      right: 300,
      bottom: 500,
      x: 0,
      y: 0,
      toJSON: () => {},
    })
    // Full-width box: travelW = 300 - 300 = 0
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue({
      width: 300,
      height: 100,
      top: 0,
      left: 0,
      right: 300,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => {},
    })

    fireEvent.pointerDown(handle, { pointerId: 1, clientX: 0, clientY: 100 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 90, clientY: 100 })
    fireEvent.pointerUp(handle, { pointerId: 1, clientX: 90, clientY: 100 })

    expect(onPositionChange).toHaveBeenCalledWith({ x: 30, y: 50 })
  })
})
