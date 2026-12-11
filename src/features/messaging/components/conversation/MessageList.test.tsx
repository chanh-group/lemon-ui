// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MediaBubble,
  MessageReplyBubbleQuote,
  MessageRowView,
  StoryReplyQuote,
} from './MessageList'
import { useReplyTarget } from '@/features/messaging/hooks/useReplyTarget'
import type { MessageReplyTarget } from '@/features/messaging/types/message.types'

describe('message sender avatar', () => {
  it('shows member initials when a group sender has no photo instead of the group image', () => {
    const { container } = render(
      <MessageRowView
        group={{
          fromMe: false,
          sender: 'An Tran',
          messages: [
            {
              id: 'member-msg',
              fromMe: false,
              sender: 'An Tran',
              senderAvatarUrl: null,
              kind: 'text',
              text: 'Hello',
              time: '10:00',
            },
          ],
        }}
        messageIndex={0}
        senderLabel="Different Team"
        senderAvatarUrl="group.png"
        isGroup
        onOpenLightbox={vi.fn()}
        onOpenDocument={vi.fn()}
      />,
    )
    expect(container.querySelector('[data-slot=avatar-fallback]')?.textContent).toBe('AT')
    expect(screen.getByText('An Tran')).toBeTruthy()
    expect(screen.getByText('An Tran').closest('[data-message-bubble]')).toBeNull()
    expect(container.querySelector('[data-message-bubble]')?.textContent).toBe('Hello')
    expect(screen.queryByText('Different Team')).toBeNull()
  })

  it('reserves the sender column but only renders an avatar on the last message in a cluster', () => {
    const group = {
      fromMe: false,
      sender: 'An Tran',
      messages: [
        {
          id: 'first',
          fromMe: false,
          sender: 'An Tran',
          kind: 'text' as const,
          text: 'First',
          time: '10:00',
        },
        {
          id: 'last',
          fromMe: false,
          sender: 'An Tran',
          kind: 'text' as const,
          text: 'Last',
          time: '10:00',
        },
      ],
    }
    const props = {
      group,
      senderLabel: 'An Tran',
      isGroup: true,
      onOpenLightbox: vi.fn(),
      onOpenDocument: vi.fn(),
    }
    const { container, rerender } = render(<MessageRowView {...props} messageIndex={0} />)
    expect(container.querySelector('[data-slot=avatar]')).toBeNull()
    expect(screen.getAllByText('An Tran')).toHaveLength(1)
    rerender(<MessageRowView {...props} messageIndex={1} />)
    expect(container.querySelectorAll('[data-slot=avatar]')).toHaveLength(1)
    expect(screen.queryByText('An Tran')).toBeNull()
  })

  it.each([
    { isGroup: false, fromMe: false },
    { isGroup: true, fromMe: true },
  ])('does not add a sender label to direct or outgoing messages (%j)', ({ isGroup, fromMe }) => {
    render(
      <MessageRowView
        group={{
          fromMe,
          sender: 'An Tran',
          messages: [
            {
              id: 'no-label',
              fromMe,
              sender: 'An Tran',
              kind: 'text',
              text: 'Hello',
              time: '10:00',
            },
          ],
        }}
        messageIndex={0}
        senderLabel="Peer"
        isGroup={isGroup}
        onOpenLightbox={vi.fn()}
        onOpenDocument={vi.fn()}
      />,
    )
    expect(screen.queryByText('An Tran')).toBeNull()
  })

  it('places the group sender outside a photo bubble as well as text', () => {
    const { container } = render(
      <MessageRowView
        group={{
          fromMe: false,
          sender: 'An Tran',
          messages: [
            {
              id: 'photo',
              fromMe: false,
              sender: 'An Tran',
              kind: 'photo',
              time: '10:00',
              attachments: [
                {
                  id: 'image',
                  kind: 'IMAGE',
                  fileName: 'photo.png',
                  mimeType: 'image/png',
                  sizeBytes: 1,
                  previewUrl: 'data:image/png;base64,AA==',
                  downloadUrl: '/photo.png',
                },
              ],
            },
          ],
        }}
        messageIndex={0}
        senderLabel="Team"
        isGroup
        onOpenLightbox={vi.fn()}
        onOpenDocument={vi.fn()}
      />,
    )
    expect(screen.getByText('An Tran').closest('[data-message-bubble]')).toBeNull()
    expect(container.querySelector('[data-message-bubble] img')).toBeTruthy()
    expect(container.querySelector('[data-message-bubble]')?.textContent).not.toContain('An Tran')
  })
})

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('@/features/messaging/hooks/useReplyTarget', () => ({
  useReplyTarget: vi.fn(),
}))

const mockedUseReplyTarget = useReplyTarget as unknown as ReturnType<typeof vi.fn>

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const alivePreview = {
  id: 's1',
  kind: 'IMAGE' as const,
  bucket: 'stories',
  objectKey: 's1.jpg',
  caption: 'At the beach',
  background: null,
  mediaUrl: 'https://r2/s1.jpg',
}

describe('message action pending', () => {
  it('keeps an already revoked message visible and hides actions while pending', () => {
    render(
      <MessageRowView
        conversationId="c1"
        group={{
          fromMe: false,
          messages: [
            {
              id: 'm2',
              fromMe: false,
              text: '',
              kind: 'text',
              time: '10:00',
              createdAt: '2026-01-01',
              deletedAt: '2026-01-02',
            },
          ],
        }}
        messageIndex={0}
        senderLabel="User"
        onOpenLightbox={vi.fn()}
        onOpenDocument={vi.fn()}
        onDeleteForMe={vi.fn()}
        pendingAction="delete"
      />,
    )
    expect(screen.getByText('chat.messageRevokedText')).toBeTruthy()
    expect(
      screen.getAllByRole('status').filter((node) => node.textContent === 'chat.deletingMessage'),
    ).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'chat.deleteMessage' })).toBeNull()
  })

  it('keeps the message visible and disables its actions while revoking', () => {
    render(
      <MessageRowView
        conversationId="c1"
        group={{
          fromMe: true,
          messages: [
            {
              id: 'm1',
              fromMe: true,
              text: 'Hello',
              kind: 'text',
              time: '10:00',
              createdAt: '2026-01-01',
            },
          ],
        }}
        messageIndex={0}
        senderLabel="User"
        onOpenLightbox={vi.fn()}
        onOpenDocument={vi.fn()}
        onRevoke={vi.fn()}
        onDeleteForMe={vi.fn()}
        onReply={vi.fn()}
        pendingAction="revoke"
      />,
    )
    expect(screen.getByText('Hello')).toBeTruthy()
    expect(
      screen.getAllByRole('status').filter((node) => node.textContent === 'chat.revokingMessage'),
    ).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Tùy chọn khác' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'chat.replyMessage' })).toBeNull()
  })
})

describe('StoryReplyQuote', () => {
  it('shows the gone label and stays inert when the story preview is redacted', () => {
    const onOpen = vi.fn()

    render(<StoryReplyQuote preview={null} onOpen={onOpen} />)

    expect(screen.getByText('chat.replyUnavailableStory')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    fireEvent.click(screen.getByText('chat.replyUnavailableStory'))
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('renders caption and media from the payload and opens the story when alive', () => {
    const onOpen = vi.fn()

    render(<StoryReplyQuote preview={alivePreview} onOpen={onOpen} />)

    expect(screen.getByText('At the beach')).toBeTruthy()
    expect(document.querySelector('img')?.getAttribute('src')).toBe('https://r2/s1.jpg')
    fireEvent.click(screen.getByRole('button'))
    expect(onOpen).toHaveBeenCalledWith('s1')
  })

  it('paints a text story preview with the creation gradient instead of a black box (#51)', () => {
    const { container } = render(
      <StoryReplyQuote
        preview={{ ...alivePreview, kind: 'TEXT', mediaUrl: null, caption: 'chsdhisoeksc' }}
      />,
    )

    const box = container.querySelector('span[class*="aspect-9/16"]') as HTMLElement
    expect(box.className).toContain('bg-linear-to-br')
    expect(box.className).toContain('from-lime-300')
    expect(box.getAttribute('style')).toBeNull()
  })

  it('labels a captionless story reply without the untitled fallback', () => {
    render(
      <StoryReplyQuote
        preview={{ ...alivePreview, caption: null }}
        isMe
        authorName="Trọng"
        interaction="reply"
      />,
    )

    expect(screen.getByText('chat.repliedToStoryOf')).toBeTruthy()
    expect(screen.queryByText('chat.unnamedStory')).toBeNull()
    expect(document.querySelector('img')?.getAttribute('src')).toBe('https://r2/s1.jpg')
  })

  it('labels an incoming story reply and a story reaction differently', () => {
    render(
      <StoryReplyQuote
        preview={{ ...alivePreview, caption: null }}
        authorName="Trọng"
        interaction="reply"
      />,
    )
    expect(screen.getByText('chat.partnerRepliedToYourStory')).toBeTruthy()

    cleanup()

    render(
      <StoryReplyQuote
        preview={{ ...alivePreview, caption: null }}
        authorName="Trọng"
        interaction="reaction"
      />,
    )
    expect(screen.getByText('chat.partnerReactedStory')).toBeTruthy()
  })
})

describe('MessageReplyBubbleQuote', () => {
  const storyTarget: MessageReplyTarget = {
    id: 'm1',
    senderId: 'u1',
    kind: 'STORY_REPLY',
    body: 'Bạn nam kdc à',
    deletedAt: null,
    storyPreview: alivePreview,
  }

  it('renders the gone label for a redacted story target and cannot navigate', () => {
    mockedUseReplyTarget.mockReturnValue({
      target: { ...storyTarget, storyPreview: null },
      isLoading: false,
      isUnavailable: false,
    })
    const onJumpToMessage = vi.fn()

    render(
      <MessageReplyBubbleQuote
        conversationId="c1"
        replyToId="m1"
        onJumpToMessage={onJumpToMessage}
      />,
    )

    expect(screen.getByText('chat.replyUnavailableStory')).toBeTruthy()
    expect(screen.queryByText('At the beach')).toBeNull()
    expect(screen.queryByText('Bạn nam kdc à')).toBeNull()
    fireEvent.click(screen.getByRole('button'))
    expect(onJumpToMessage).not.toHaveBeenCalled()
  })

  it('quotes the story caption with its media from the payload and navigates when alive', () => {
    mockedUseReplyTarget.mockReturnValue({
      target: storyTarget,
      isLoading: false,
      isUnavailable: false,
    })
    const onJumpToMessage = vi.fn()

    render(
      <MessageReplyBubbleQuote
        conversationId="c1"
        replyToId="m1"
        onJumpToMessage={onJumpToMessage}
      />,
    )

    expect(screen.getByText('At the beach')).toBeTruthy()
    expect(document.querySelector('img')?.getAttribute('src')).toBe('https://r2/s1.jpg')
    fireEvent.click(screen.getByRole('button'))
    expect(onJumpToMessage).toHaveBeenCalledWith('m1')
  })

  it('renders the unavailable label without navigation when the target is gone', () => {
    mockedUseReplyTarget.mockReturnValue({ target: null, isLoading: false, isUnavailable: true })
    const onJumpToMessage = vi.fn()

    render(
      <MessageReplyBubbleQuote
        conversationId="c1"
        replyToId="m1"
        onJumpToMessage={onJumpToMessage}
      />,
    )

    expect(screen.getByText('chat.replyUnavailableContent')).toBeTruthy()
    fireEvent.click(screen.getByRole('button'))
    expect(onJumpToMessage).not.toHaveBeenCalled()
  })

  it('uses the compact photo label instead of an image filename and retains that filename as alt text', () => {
    const fileName = `${'Teemo-joins-2XKO-trailer-gameplay-and-release-date-'.repeat(2)}image.png`
    mockedUseReplyTarget.mockReturnValue({
      target: {
        id: 'image-target',
        senderId: 'u1',
        kind: 'IMAGE',
        body: null,
        deletedAt: null,
        attachments: [
          {
            id: 'image-1',
            kind: 'IMAGE',
            fileName,
            mimeType: 'image/png',
            sizeBytes: 100,
            previewUrl: 'https://r2/image.png',
            downloadUrl: 'https://r2/image.png',
          },
        ],
      },
      isLoading: false,
      isUnavailable: false,
    })

    render(<MessageReplyBubbleQuote conversationId="c1" replyToId="image-target" />)

    expect(screen.getByText('chat.photo')).toBeTruthy()
    expect(screen.queryByText(fileName)).toBeNull()
    expect(screen.getByRole('img', { name: fileName })).toBeTruthy()
    expect(screen.getByRole('button').className).toContain('overflow-hidden')
  })

  it('keeps a document filename but constrains it to a truncating quote container', () => {
    const fileName = `${'very-long-document-name-without-spaces-'.repeat(5)}report.pdf`
    mockedUseReplyTarget.mockReturnValue({
      target: {
        id: 'file-target',
        senderId: 'u1',
        kind: 'FILE',
        body: null,
        deletedAt: null,
        attachments: [
          {
            id: 'file-1',
            kind: 'FILE',
            fileName,
            mimeType: 'application/pdf',
            sizeBytes: 100,
            previewUrl: '',
            downloadUrl: 'https://r2/report.pdf',
          },
        ],
      },
      isLoading: false,
      isUnavailable: false,
    })

    render(<MessageReplyBubbleQuote conversationId="c1" replyToId="file-target" />)

    expect(screen.getByText(fileName).className).toContain('truncate')
    expect(screen.getByRole('button').className).toContain('min-w-0')
  })
})

describe('MediaBubble fallback', () => {
  it('uses the compact photo label and protects the fallback layout from a long filename', () => {
    render(
      <MediaBubble
        kind="photo"
        label={`${'very-long-image-name-without-spaces-'.repeat(5)}image.png`}
      />,
    )

    const label = screen.getByText('chat.photo')
    expect(label.className).toContain('truncate')
    expect(label.parentElement?.className).toContain('overflow-hidden')
  })

  it('uses the video label instead of a long video filename', () => {
    render(<MediaBubble kind="video" label={`${'long-video-name-'.repeat(10)}.mp4`} />)

    expect(screen.getByText('chat.video')).toBeTruthy()
    expect(screen.queryByText(/long-video-name/)).toBeNull()
  })
})
