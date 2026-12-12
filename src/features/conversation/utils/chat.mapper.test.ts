import { describe, expect, it } from 'vitest'
import {
  ATTACHMENT_PREVIEW_TOKEN,
  MESSAGE_REVOKED_PREVIEW_TOKEN,
  STORY_REACTION_PREVIEW_TOKEN,
  buildDayGroupsFromMessages,
  getConversationPreview,
  getShortName,
  mapConversationResponse,
  mapMessageResponse,
  updateConversationLastMessage,
  sortConversations,
} from './chat.mapper'
import type {
  Conversation,
  ConversationResponse,
} from '@/features/conversation/types/conversation.types'
import type { MessageResponse } from '@/features/messaging/types/message.types'
import vi from '@/locales/vi.json'
import en from '@/locales/en.json'

function makeMockT(lang: 'vi' | 'en') {
  const dict =
    lang === 'vi' ? (vi.chat as Record<string, string>) : (en.chat as Record<string, string>)
  return (key: string, options?: Record<string, unknown>) => {
    const k = key.replace(/^chat\./, '')
    let val = dict[k] || key
    if (options) {
      for (const [prop, v] of Object.entries(options)) {
        val = val.replace(`{{${prop}}}`, String(v))
      }
    }
    return val
  }
}

describe('conversation cache updates', () => {
  const conversation: ConversationResponse = {
    id: 'c',
    kind: 'DIRECT',
    partner: { id: 'other', fullName: 'Alex', username: 'alex', avatarUrl: null, isOnline: false },
    lastMessagePreview: 'server preview',
    lastMessageAt: '2026-01-01T00:00:00Z',
    unreadCount: 0,
    createdAt: '2026-01-01T00:00:00Z',
  }
  const message: MessageResponse = {
    id: 'm',
    conversationId: 'c',
    senderId: 'me',
    kind: 'IMAGE',
    body: null,
    replyToId: null,
    createdAt: '2026-01-02T00:00:00Z',
    editedAt: null,
    deletedAt: null,
  }

  it('preserves sender and attachment metadata for previews', () => {
    expect(updateConversationLastMessage(conversation, message)).toMatchObject({
      lastMessagePreview: ATTACHMENT_PREVIEW_TOKEN,
      lastMessageSenderId: 'me',
      lastMessageDetail: message,
    })
  })

  it('does not let older or unrelated messages overwrite the inbox', () => {
    expect(
      updateConversationLastMessage(conversation, {
        ...message,
        createdAt: '2025-01-01T00:00:00Z',
      }),
    ).toBe(conversation)
    expect(
      updateConversationLastMessage(conversation, { ...message, conversationId: 'other' }),
    ).toBe(conversation)
  })

  it('keeps call markers out of the inbox preview and order', () => {
    expect(
      updateConversationLastMessage(conversation, { ...message, kind: 'CALL', callId: 'call-1' }),
    ).toBe(conversation)
  })

  it('keeps story reaction previews and attachment captions consistent with the server', () => {
    expect(
      updateConversationLastMessage(conversation, {
        ...message,
        kind: 'STORY_REACTION',
        body: '🔥',
      }).lastMessagePreview,
    ).toBe(STORY_REACTION_PREVIEW_TOKEN)
    expect(
      updateConversationLastMessage(conversation, {
        ...message,
        body: 'caption',
      }).lastMessagePreview,
    ).toBe('caption')
  })
})

describe('chat.mapper', () => {
  it('offers editing only for persisted text sent by the current user', () => {
    const raw: MessageResponse = {
      id: 'message-1',
      conversationId: 'conv',
      senderId: 'me',
      kind: 'TEXT',
      body: 'hello',
      replyToId: null,
      createdAt: '2026-01-01T00:00:00Z',
      editedAt: null,
      deletedAt: null,
    }

    expect(mapMessageResponse(raw, 'me').canEdit).toBe(true)
    expect(mapMessageResponse(raw, 'other').canEdit).toBe(false)
    expect(mapMessageResponse({ ...raw, kind: 'STORY_REPLY' }, 'me').canEdit).toBe(false)
    expect(mapMessageResponse({ ...raw, kind: 'IMAGE' }, 'me').canEdit).toBe(false)
    expect(mapMessageResponse({ ...raw, kind: 'CALL' }, 'me').canEdit).toBe(false)
    expect(mapMessageResponse({ ...raw, id: 'temp-1' }, 'me').canEdit).toBe(false)
    expect(mapMessageResponse({ ...raw, sendState: 'uncertain' }, 'me').canEdit).toBe(false)
    expect(mapMessageResponse({ ...raw, deletedAt: '2026-01-02T00:00:00Z' }, 'me').canEdit).toBe(
      false,
    )
  })

  it('preserves story replies and the referenced message in the timeline', () => {
    const target = {
      id: 'original',
      senderId: 'other',
      kind: 'TEXT' as const,
      body: 'hello',
      deletedAt: null,
    }
    const story = { id: 'story', kind: 'TEXT' as const, caption: 'My day' }
    const raw: MessageResponse = {
      id: 'reply',
      conversationId: 'conv',
      senderId: 'me',
      kind: 'STORY_REPLY',
      body: 'answer',
      replyToId: 'original',
      replyTarget: target,
      storyId: 'story',
      storyPreview: story,
      createdAt: '2026-10-25T10:00:00Z',
      editedAt: null,
      deletedAt: null,
    }
    expect(mapMessageResponse(raw, 'me')).toMatchObject({
      replyToId: 'original',
      replyTarget: target,
      storyPreview: story,
    })
  })

  it('shows an uncertain send without presenting it as confirmed', () => {
    const message: MessageResponse = {
      id: 'temp-1',
      conversationId: 'conv',
      senderId: 'me',
      kind: 'TEXT',
      body: 'hello',
      replyToId: null,
      createdAt: '2026-01-01T00:00:00Z',
      editedAt: null,
      deletedAt: null,
      sendState: 'uncertain',
    }
    expect(mapMessageResponse(message, 'me').status).toBe('uncertain')
  })
  it('maps an image attachment message correctly', () => {
    const raw: MessageResponse = {
      id: 'msg-1',
      conversationId: 'conv-1',
      senderId: 'user-me',
      body: 'Check this image',
      kind: 'IMAGE',
      replyToId: null,
      editedAt: null,
      deletedAt: null,
      attachments: [
        {
          id: 'att-1',
          fileName: 'photo.png',
          sizeBytes: 1024,
          mimeType: 'image/png',
          previewUrl: 'https://r2/photo.png',
          downloadUrl: 'https://r2/photo.png?dl=1',
          kind: 'IMAGE',
        },
      ],
      createdAt: '2026-10-25T10:00:00Z',
    }

    const mapped = mapMessageResponse(raw, 'user-me')
    expect(mapped.id).toBe('msg-1')
    expect(mapped.fromMe).toBe(true)
    expect(mapped.text).toBe('Check this image')
    expect(mapped.kind).toBe('photo')
    expect(mapped.attachments?.length).toBe(1)
    expect(mapped.photoLabel).toBe('photo.png')
    expect(mapped.status).toBe('sent')
  })

  it('maps a file attachment message for another sender', () => {
    const raw: MessageResponse = {
      id: 'msg-2',
      conversationId: 'conv-1',
      senderId: 'user-other',
      body: 'Here is the report',
      kind: 'FILE',
      replyToId: null,
      editedAt: null,
      deletedAt: null,
      attachments: [
        {
          id: 'att-2',
          fileName: 'report.pdf',
          sizeBytes: 2048,
          mimeType: 'application/pdf',
          previewUrl: 'https://r2/report.pdf',
          downloadUrl: 'https://r2/report.pdf?dl=1',
          kind: 'FILE',
        },
      ],
      createdAt: '2026-10-25T10:05:00Z',
    }

    const mapped = mapMessageResponse(raw, 'user-me')
    expect(mapped.fromMe).toBe(false)
    expect(mapped.kind).toBe('file')
    expect(mapped.photoLabel).toBe('report.pdf')
    expect(mapped.status).toBeUndefined()
  })

  it('maps revoked message with fallback text', () => {
    const raw: MessageResponse = {
      id: 'msg-3',
      conversationId: 'conv-1',
      senderId: 'user-me',
      body: 'Secret message',
      kind: 'TEXT',
      replyToId: null,
      editedAt: null,
      createdAt: '2026-10-25T10:10:00Z',
      deletedAt: '2026-10-25T10:15:00Z',
    }

    const mapped = mapMessageResponse(raw, 'user-me')
    expect(mapped.text).toBe('')
    expect(mapped.deletedAt).toBe('2026-10-25T10:15:00Z')
  })

  it('groups messages by day correctly', () => {
    const messages = [
      {
        id: '1',
        fromMe: true,
        text: 'Morning',
        kind: 'text' as const,
        time: '09:00',
        createdAt: '2026-10-25T09:00:00.000Z',
      },
      {
        id: '2',
        fromMe: false,
        text: 'Hello',
        kind: 'text' as const,
        time: '09:05',
        createdAt: '2026-10-25T09:05:00.000Z',
      },
    ]

    const groups = buildDayGroupsFromMessages(messages)
    expect(groups.length).toBe(1)
    expect(groups[0].messages.length).toBe(2)
  })

  it('maps conversation partner avatar correctly', () => {
    const raw: ConversationResponse = {
      id: 'conv-1',
      kind: 'DIRECT',
      createdAt: '2026-11-09T10:00:00Z',
      lastMessageAt: '2026-11-09T10:30:00Z',
      lastMessagePreview: 'Xin chào',
      unreadCount: 2,
      partner: {
        id: 'user-partner',
        username: 'lemon_friend',
        fullName: 'Lemon Friend',
        avatarUrl: 'https://images.example.com/avatar.jpg',
        isOnline: true,
      },
    }

    const mapped = mapConversationResponse(raw)
    expect(mapped.id).toBe('conv-1')
    expect(mapped.name).toBe('Lemon Friend')
    expect(mapped.partnerAvatar).toBe('https://images.example.com/avatar.jpg')
    expect(mapped.online).toBe(true)
    expect(mapped.unread).toBe(2)
  })

  it('maps conversation when partner has null avatar', () => {
    const raw: ConversationResponse = {
      id: 'conv-2',
      kind: 'DIRECT',
      createdAt: '2026-11-09T10:00:00Z',
      partner: {
        id: 'user-partner-2',
        username: 'no_avatar_user',
        fullName: 'No Avatar',
        avatarUrl: null,
      },
    }

    const mapped = mapConversationResponse(raw)
    expect(mapped.partnerAvatar).toBeNull()
    expect(mapped.name).toBe('No Avatar')
  })

  it('preserves the revoked marker so each locale can translate it', () => {
    const raw: ConversationResponse = {
      id: 'conv-revoked',
      kind: 'DIRECT',
      createdAt: '2026-11-09T10:00:00Z',
      lastMessagePreview: MESSAGE_REVOKED_PREVIEW_TOKEN,
      unreadCount: 0,
    }
    const mapped = mapConversationResponse(raw)
    const preview = getConversationPreview({
      conversation: mapped,
      currentUserId: 'user-me',
      lang: 'en',
      t: makeMockT('en'),
    })

    expect(mapped.preview).toBe('[message-revoked]')
    expect(preview.text).toBe('This message was deleted')
  })

  it('maps reactions and isForwarded flag correctly', () => {
    const raw: MessageResponse = {
      id: 'msg-fwd',
      conversationId: 'conv-1',
      senderId: 'user-me',
      body: 'Forwarded text',
      kind: 'TEXT',
      replyToId: null,
      editedAt: null,
      deletedAt: null,
      isForwarded: true,
      reactions: [
        { emoji: '❤️', count: 2, userIds: ['user-me', 'user-other'] },
        { emoji: '👍', count: 1, userIds: ['user-other'] },
      ],
      createdAt: '2026-11-09T10:00:00Z',
    }

    const mapped = mapMessageResponse(raw, 'user-me')
    expect(mapped.isForwarded).toBe(true)
    expect(mapped.reactions).toHaveLength(2)
    expect(mapped.reactions![0].emoji).toBe('❤️')
    expect(mapped.reactions![0].count).toBe(2)
  })

  it('maps temp optimistic message to status sending and preserved clientMsgId', () => {
    const raw: MessageResponse = {
      id: 'temp-c123',
      clientMsgId: 'c123',
      conversationId: 'conv-1',
      senderId: 'user-me',
      body: 'Optimistic text',
      kind: 'TEXT',
      replyToId: null,
      editedAt: null,
      deletedAt: null,
      createdAt: '2026-11-09T10:00:00Z',
    }

    const mapped = mapMessageResponse(raw, 'user-me')
    expect(mapped.id).toBe('temp-c123')
    expect(mapped.status).toBe('sending')
    expect(mapped.fromMe).toBe(true)

    const sentMessage: MessageResponse = {
      ...raw,
      id: 'real-msg-id-123',
    }
    const mappedSent = mapMessageResponse(sentMessage, 'user-me')
    expect(mappedSent.status).toBe('sent')

    const partnerMessage: MessageResponse = {
      ...raw,
      id: 'partner-msg-id',
      senderId: 'user-partner',
    }
    const mappedPartner = mapMessageResponse(partnerMessage, 'user-me')
    expect(mappedPartner.status).toBeUndefined()
  })

  describe('getShortName', () => {
    it('extracts given name in Vietnamese (last word)', () => {
      expect(getShortName('Nguyễn Hiệu', 'vi')).toBe('Hiệu')
      expect(getShortName('Phạm Lan Nhi', 'vi')).toBe('Nhi')
      expect(getShortName('Nam Pham', 'vi')).toBe('Pham')
      expect(getShortName('Hiệu', 'vi')).toBe('Hiệu')
    })

    it('extracts first name in English (first word)', () => {
      expect(getShortName('John Smith', 'en')).toBe('John')
      expect(getShortName('Alice', 'en')).toBe('Alice')
    })

    it('handles empty or null safely', () => {
      expect(getShortName('', 'vi')).toBe('')
      expect(getShortName(null, 'vi')).toBe('')
    })
  })

  describe('getConversationPreview', () => {
    const tVi = makeMockT('vi')
    const tEn = makeMockT('en')

    const baseConv: Conversation = {
      id: 'c1',
      name: 'Nguyễn Hiệu',
      preview: 'Hello',
      previewKind: 'text',
      time: '18:40',
      unread: 0,
      online: true,
      isGroup: false,
      partnerId: 'user-partner',
      lastMessageSenderId: 'user-partner',
    }

    it('Rule 1: shows "{count} tin nhắn mới", bold and blue dot when unread > 0 (VI)', () => {
      const res = getConversationPreview({
        conversation: { ...baseConv, unread: 29 },
        currentUserId: 'user-me',
        lang: 'vi',
        t: tVi,
      })
      expect(res.text).toBe('29 tin nhắn mới')
      expect(res.isBold).toBe(true)
      expect(res.showBlueDot).toBe(true)
    })

    it('Rule 1: shows "{count} new messages", bold and blue dot when unread > 0 (EN)', () => {
      const res1 = getConversationPreview({
        conversation: { ...baseConv, unread: 1 },
        currentUserId: 'user-me',
        lang: 'en',
        t: tEn,
      })
      expect(res1.text).toBe('1 new message')
      expect(res1.isBold).toBe(true)
      expect(res1.showBlueDot).toBe(true)

      const res29 = getConversationPreview({
        conversation: { ...baseConv, unread: 29 },
        currentUserId: 'user-me',
        lang: 'en',
        t: tEn,
      })
      expect(res29.text).toBe('29 new messages')
      expect(res29.isBold).toBe(true)
      expect(res29.showBlueDot).toBe(true)
    })

    it('Rule 1: shows normal message text, muted and no blue dot when unread === 0 from partner', () => {
      const res = getConversationPreview({
        conversation: {
          ...baseConv,
          unread: 0,
          preview: 'Ừm, cho ra túi cầm cho dễ',
          lastMessageSenderId: 'user-partner',
        },
        currentUserId: 'user-me',
        lang: 'vi',
        t: tVi,
      })
      expect(res.text).toBe('Ừm, cho ra túi cầm cho dễ')
      expect(res.isBold).toBe(false)
      expect(res.showBlueDot).toBe(false)
    })

    it('Rule 2: shows "Bạn: ..." when last sender was me (VI)', () => {
      const res = getConversationPreview({
        conversation: {
          ...baseConv,
          unread: 0,
          preview: 'Hicc',
          lastMessageSenderId: 'user-me',
        },
        currentUserId: 'user-me',
        lang: 'vi',
        t: tVi,
      })
      expect(res.text).toBe('Bạn: Hicc')
      expect(res.isBold).toBe(false)
      expect(res.showBlueDot).toBe(false)
    })

    it('Rule 2: shows "You: ..." when last sender was me (EN)', () => {
      const res = getConversationPreview({
        conversation: {
          ...baseConv,
          unread: 0,
          preview: 'Hello there',
          lastMessageSenderId: 'user-me',
        },
        currentUserId: 'user-me',
        lang: 'en',
        t: tEn,
      })
      expect(res.text).toBe('You: Hello there')
      expect(res.isBold).toBe(false)
      expect(res.showBlueDot).toBe(false)
    })

    it('Rule 3: shows "Bạn đã gửi một file đính kèm." when me sent attachment (VI & EN)', () => {
      const resVi = getConversationPreview({
        conversation: {
          ...baseConv,
          unread: 0,
          preview: '[attachment]',
          lastMessageSenderId: 'user-me',
        },
        currentUserId: 'user-me',
        lang: 'vi',
        t: tVi,
      })
      expect(resVi.text).toBe('Bạn đã gửi một file đính kèm.')

      const resEn = getConversationPreview({
        conversation: {
          ...baseConv,
          unread: 0,
          preview: '[attachment]',
          lastMessageSenderId: 'user-me',
        },
        currentUserId: 'user-me',
        lang: 'en',
        t: tEn,
      })
      expect(resEn.text).toBe('You sent an attachment.')
    })

    it('Rule 3: shows "[Name] đã gửi một file đính kèm." when partner sent attachment (VI & EN)', () => {
      const resVi = getConversationPreview({
        conversation: {
          ...baseConv,
          name: 'Nguyễn Hiệu',
          unread: 0,
          preview: '[attachment]',
          lastMessageSenderId: 'user-partner',
        },
        currentUserId: 'user-me',
        lang: 'vi',
        t: tVi,
      })
      expect(resVi.text).toBe('Hiệu đã gửi một file đính kèm.')

      const resEn = getConversationPreview({
        conversation: {
          ...baseConv,
          name: 'John Smith',
          unread: 0,
          preview: '[attachment]',
          lastMessageSenderId: 'user-partner',
        },
        currentUserId: 'user-me',
        lang: 'en',
        t: tEn,
      })
      expect(resEn.text).toBe('John sent an attachment.')
    })

    it('handles revoked message', () => {
      const res = getConversationPreview({
        conversation: {
          ...baseConv,
          unread: 0,
          preview: MESSAGE_REVOKED_PREVIEW_TOKEN,
        },
        currentUserId: 'user-me',
        lang: 'vi',
        t: tVi,
      })
      expect(res.text).toBe('Tin nhắn đã bị thu hồi')

      const legacyRes = getConversationPreview({
        conversation: { ...baseConv, unread: 0, preview: 'Tin nhắn đã bị thu hồi' },
        currentUserId: 'user-me',
        lang: 'vi',
        t: tVi,
      })
      expect(legacyRes.text).toBe('Tin nhắn đã bị thu hồi')
    })
  })
})

describe('inbox activity order', () => {
  it('moves both received and sent messages immediately, while replay cannot bump an old conversation', () => {
    const base = {
      kind: 'DIRECT',
      createdAt: '2026-01-01T00:00:00Z',
      lastMessageAt: '2026-01-01T00:00:01Z',
    } as ConversationResponse
    const old = { ...base, id: 'old' }
    const recent = { ...base, id: 'recent', lastMessageAt: '2026-01-01T00:00:03Z' }
    for (const senderId of ['me', 'peer']) {
      const next = updateConversationLastMessage(old, {
        id: 'new',
        conversationId: 'old',
        senderId,
        kind: 'TEXT',
        body: 'hello',
        createdAt: '2026-01-01T00:00:04Z',
      } as MessageResponse)
      expect(sortConversations([recent, next]).map((item) => item.id)).toEqual(['old', 'recent'])
    }
    const replay = updateConversationLastMessage(old, {
      conversationId: 'old',
      kind: 'TEXT',
      createdAt: '2025-01-01T00:00:00Z',
    } as MessageResponse)
    expect(sortConversations([replay, recent]).map((item) => item.id)).toEqual(['recent', 'old'])
    expect([old, recent].map((item) => item.id)).toEqual(['old', 'recent'])
  })
})
