import { describe, expect, it } from 'vitest'
import {
  ATTACHMENT_PREVIEW_TOKEN,
  STORY_REACTION_PREVIEW_TOKEN,
} from '../../conversation/utils/chat.mapper'
import type { ConversationResponse } from '../../conversation/types/conversation.types'
import type { MessageResponse } from '../types/message.types'
import { applyOptimisticConversationPreview } from './useMessages'

const conversation: ConversationResponse = {
  id: 'conversation-1',
  kind: 'DIRECT',
  lastMessagePreview: null,
  lastMessageAt: null,
  createdAt: '2026-01-01T00:00:00Z',
  unreadCount: 0,
}

const storyReaction: MessageResponse = {
  id: 'temp-story-reaction',
  conversationId: conversation.id,
  senderId: 'me',
  kind: 'STORY_REACTION',
  body: '🔥',
  replyToId: null,
  createdAt: '2026-01-02T00:00:00Z',
  editedAt: null,
  deletedAt: null,
}

describe('optimistic conversation previews', () => {
  it('uses the backend story-reaction token instead of its emoji body', () => {
    expect(applyOptimisticConversationPreview(conversation, storyReaction).lastMessagePreview).toBe(
      STORY_REACTION_PREVIEW_TOKEN,
    )
  })

  it('uses the shared attachment token for optimistic attachment previews', () => {
    expect(
      applyOptimisticConversationPreview(conversation, {
        ...storyReaction,
        kind: 'IMAGE',
        body: null,
        attachments: [
          {
            id: 'attachment-1',
            kind: 'IMAGE',
            fileName: 'photo.png',
            mimeType: 'image/png',
            sizeBytes: 1,
            previewUrl: '',
            downloadUrl: '',
          },
        ],
      }).lastMessagePreview,
    ).toBe(ATTACHMENT_PREVIEW_TOKEN)
  })
})
