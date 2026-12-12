// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '@/i18n'
import {
  friendRelationshipFixture,
  unavailableRelationshipFixture,
} from '@/features/friend/testing/relationshipFixtures'
import { ConversationView } from './ConversationView'
import type { Conversation } from '@/features/conversation/types/conversation.types'

const mocks = vi.hoisted(() => ({
  messageListProps: vi.fn(),
}))

vi.mock('./ConversationHeader', () => ({
  ConversationHeader: () => <div data-testid="conversation-header" />,
}))
vi.mock('./ConversationInfoPanel', () => ({
  ConversationInfoPanel: () => <div data-testid="conversation-info" />,
}))
vi.mock('./MessageComposer', () => ({
  MessageComposer: () => <div data-testid="message-composer" />,
}))
vi.mock('./MessageList', () => ({
  MessageList: (props: { typingUserCount?: number; typingNames?: string[] }) => {
    mocks.messageListProps(props)
    return props.typingUserCount ? <div role="status">{props.typingNames?.join(', ')}</div> : null
  },
}))

const conversation: Conversation = {
  id: 'group-1',
  name: 'Study group',
  preview: '',
  previewKind: 'text',
  time: '',
  unread: 0,
  online: true,
  isGroup: true,
}

const baseProps = {
  conversation,
  isVisible: true,
  groups: [],
  messagesLoading: false,
  onRetryMessages: vi.fn(),
  hasOlderMessages: false,
  isLoadingOlderMessages: false,
  isFetchingMessages: false,
  onLoadOlderMessages: vi.fn(async () => undefined),
  hasNewerMessages: false,
  isLoadingNewerMessages: false,
  onLoadNewerMessages: vi.fn(async () => undefined),
  hasLatest: true,
  onLoadLatest: vi.fn(async () => undefined),
  onVisibleMessage: vi.fn(),
  onRetryMessage: vi.fn(),
  onPositionChange: vi.fn(),
  onSend: vi.fn(async () => true),
  isSending: false,
  showBack: false,
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('keeps the decorative conversation backdrop outside the scrollable message list', () => {
  const { container } = render(<ConversationView {...baseProps} />)
  const backdrop = container.querySelector('[data-surface="chat"]')
  expect(backdrop?.getAttribute('aria-hidden')).toBe('true')
  expect(backdrop?.parentElement).toBe(container.querySelector('.overflow-y-auto')?.parentElement)
  expect(backdrop?.children).toHaveLength(0)
})

describe('ConversationView typing integration', () => {
  it('renders one typing status through MessageList at the latest position', () => {
    render(<ConversationView {...baseProps} typingUserCount={2} typingNames={['Alice', 'Bob']} />)

    expect(screen.getAllByRole('status')).toHaveLength(1)
    expect(screen.getByRole('status').textContent).toBe('Alice, Bob')
    expect(mocks.messageListProps).toHaveBeenLastCalledWith(
      expect.objectContaining({
        typingUserCount: 2,
        typingNames: ['Alice', 'Bob'],
      }),
    )
  })

  it('does not show typing while the timeline is away from the latest page', () => {
    render(
      <ConversationView
        {...baseProps}
        hasLatest={false}
        typingUserCount={1}
        typingNames={['Alice']}
      />,
    )

    expect(screen.queryByRole('status')).toBeNull()
    expect(mocks.messageListProps).not.toHaveBeenCalled()
  })
})

describe('ConversationView load-older at the top edge', () => {
  const scrollable = (container: HTMLElement) =>
    container.querySelector<HTMLElement>('.overflow-y-auto')

  it('loads older history when the user wheels up while pinned to the top', () => {
    const onLoadOlderMessages = vi.fn(async () => undefined)
    const { container } = render(
      <ConversationView
        {...baseProps}
        hasOlderMessages
        onLoadOlderMessages={onLoadOlderMessages}
      />,
    )

    fireEvent.wheel(scrollable(container)!, { deltaY: -500 })

    expect(onLoadOlderMessages).toHaveBeenCalledTimes(1)
  })

  it('does not load history on a downward wheel', () => {
    const onLoadOlderMessages = vi.fn(async () => undefined)
    const { container } = render(
      <ConversationView
        {...baseProps}
        hasOlderMessages
        onLoadOlderMessages={onLoadOlderMessages}
      />,
    )

    fireEvent.wheel(scrollable(container)!, { deltaY: 500 })

    expect(onLoadOlderMessages).not.toHaveBeenCalled()
  })
})

describe('direct composer permissions', () => {
  it.each(['BLOCKED_BY_ME', 'UNAVAILABLE'] as const)(
    'hides the composer for %s and restores it only when BE grants send permission',
    (state) => {
      const direct = { ...conversation, isGroup: false, relationship: friendRelationshipFixture }
      const { rerender } = render(<ConversationView {...baseProps} conversation={direct} />)
      expect(screen.getByTestId('message-composer')).toBeTruthy()
      rerender(
        <ConversationView
          {...baseProps}
          conversation={{ ...direct, relationship: { ...unavailableRelationshipFixture, state } }}
        />,
      )
      expect(screen.queryByTestId('message-composer')).toBeNull()
      expect(screen.getByRole('status')).toBeTruthy()
      rerender(
        <ConversationView
          {...baseProps}
          conversation={{
            ...direct,
            relationship: { ...unavailableRelationshipFixture, state: 'NONE' },
          }}
        />,
      )
      expect(screen.queryByTestId('message-composer')).toBeNull()
      rerender(<ConversationView {...baseProps} conversation={direct} />)
      expect(screen.getByTestId('message-composer')).toBeTruthy()
    },
  )
  it('keeps group composer independent of personal block snapshots', () => {
    render(
      <ConversationView
        {...baseProps}
        conversation={{ ...conversation, relationship: unavailableRelationshipFixture }}
      />,
    )
    expect(screen.getByTestId('message-composer')).toBeTruthy()
  })
})

it('keeps the jump control outside the scrollable message content', () => {
  const { container } = render(
    <ConversationView
      {...baseProps}
      hasLatest={false}
      groups={[
        {
          date: 'Today',
          messages: [{ id: 'message', kind: 'text', fromMe: false, text: 'hello', time: '10:00' }],
        },
      ]}
    />,
  )
  const scroller = container.querySelector('.overflow-y-auto')!
  const button = screen.getByRole('button', {
    name: /Cuộn xuống tin nhắn mới nhất|Scroll to latest message/,
  })
  expect(scroller.contains(button)).toBe(false)
  expect(scroller.parentElement?.contains(button)).toBe(true)
})
