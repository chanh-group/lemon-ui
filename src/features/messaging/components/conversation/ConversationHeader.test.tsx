// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import '@/i18n'
import { ConversationHeader } from './ConversationHeader'
import type { Conversation } from '@/features/conversation/types/conversation.types'
import { STORY_AVATAR_RING } from '@/features/story/constants'
vi.mock('@/components/common/UserAvatar', () => ({
  UserAvatar: ({ className }: { className?: string }) => (
    <span data-testid="avatar" className={className} />
  ),
}))
afterEach(cleanup)
const conversation: Conversation = {
  id: 'direct',
  name: 'Andy',
  isGroup: false,
  online: true,
  preview: '',
  previewKind: 'text',
  time: '',
  unread: 0,
}
it('changes an unseen story ring to seen while retaining replay, then removes the story action when unavailable', () => {
  const open = vi.fn()
  const { rerender } = render(
    <ConversationHeader
      conversation={conversation}
      showBack={false}
      onOpenStory={open}
      storyState="unseen"
    />,
  )
  expect(screen.getByTestId('avatar').className).toBe(STORY_AVATAR_RING.unseen)
  fireEvent.click(screen.getByTestId('avatar'))
  expect(open).toHaveBeenCalledOnce()
  rerender(
    <ConversationHeader
      conversation={conversation}
      showBack={false}
      onOpenStory={open}
      storyState="seen"
    />,
  )
  expect(screen.getByTestId('avatar').className).toBe(STORY_AVATAR_RING.seen)
  fireEvent.click(screen.getByTestId('avatar'))
  expect(open).toHaveBeenCalledTimes(2)
  rerender(
    <ConversationHeader
      conversation={conversation}
      showBack={false}
      onOpenStory={open}
      storyState="unseen"
    />,
  )
  expect(screen.getByTestId('avatar').className).toBe(STORY_AVATAR_RING.unseen)
  rerender(<ConversationHeader conversation={conversation} showBack={false} />)
  expect(screen.getByTestId('avatar').closest('button')).toBeNull()
  expect(screen.getByTestId('avatar').className).not.toContain(STORY_AVATAR_RING.unseen)
})
it('does not invent unread state from the existence of a story click callback', () => {
  render(<ConversationHeader conversation={conversation} showBack={false} onOpenStory={vi.fn()} />)
  expect(screen.getByTestId('avatar').className).not.toContain(STORY_AVATAR_RING.unseen)
})
