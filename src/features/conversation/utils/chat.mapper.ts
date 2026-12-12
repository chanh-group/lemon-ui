import type {
  ChatMessage,
  DayGroup,
  MessageResponse,
} from '@/features/messaging/types/message.types'
import type {
  Conversation,
  ConversationResponse,
} from '@/features/conversation/types/conversation.types'
import i18n from '@/i18n'

export const ATTACHMENT_PREVIEW_TOKEN = '[attachment]'
export const MESSAGE_REVOKED_PREVIEW_TOKEN = '[message-revoked]'
export const STORY_REACTION_PREVIEW_TOKEN = '[story-reaction]'

/** Định dạng giờ HH:mm */
export function formatTimeHHmm(dateStrOrObj?: string | Date | null): string {
  if (!dateStrOrObj) return ''
  const d = typeof dateStrOrObj === 'string' ? new Date(dateStrOrObj) : dateStrOrObj
  if (isNaN(d.getTime())) return ''
  const hours = String(d.getHours()).padStart(2, '0')
  const minutes = String(d.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

/** Định dạng ngày hiển thị (Hôm nay, Hôm qua, hoặc DD/MM/YYYY) */
export function formatDateLabel(
  dateStrOrObj?: string | Date | null,
  todayLabel = 'Hôm nay',
): string {
  if (!dateStrOrObj) return todayLabel
  const d = typeof dateStrOrObj === 'string' ? new Date(dateStrOrObj) : dateStrOrObj
  if (isNaN(d.getTime())) return todayLabel

  const now = new Date()
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()

  if (isToday) return todayLabel

  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear()

  if (isYesterday) return 'Hôm qua'

  const day = String(d.getDate()).padStart(2, '0')
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const year = d.getFullYear()
  return `${day}/${month}/${year}`
}

/** Stable sorting preserves the server order when activities share a timestamp. */
export function sortConversations(conversations: ConversationResponse[]): ConversationResponse[] {
  const activity = (item: ConversationResponse) => {
    const value = Date.parse(item.lastMessageAt || item.createdAt)
    return Number.isFinite(value) ? value : 0
  }
  return [...conversations].sort((a, b) => activity(b) - activity(a))
}

export function updateConversationLastMessage(
  conversation: ConversationResponse,
  message: MessageResponse,
): ConversationResponse {
  if (conversation.id !== message.conversationId) return conversation
  if (message.kind === 'CALL') return conversation
  const currentTime = conversation.lastMessageAt && Date.parse(conversation.lastMessageAt)
  const messageTime = Date.parse(message.createdAt)
  if (!Number.isFinite(messageTime) || (currentTime && messageTime < currentTime))
    return conversation
  const hasAttachment =
    Boolean(message.attachments?.length) ||
    ['IMAGE', 'VIDEO', 'AUDIO', 'FILE'].includes(message.kind)
  return {
    ...conversation,
    lastMessageAt: message.createdAt,
    lastMessageSenderId: message.senderId,
    lastMessageSender: message.sender,
    lastMessageDetail: message,
    lastMessagePreview: message.deletedAt
      ? MESSAGE_REVOKED_PREVIEW_TOKEN
      : message.kind === 'STORY_REACTION'
        ? STORY_REACTION_PREVIEW_TOKEN
        : message.body
          ? message.body.slice(0, 80)
          : hasAttachment
            ? ATTACHMENT_PREVIEW_TOKEN
            : message.body,
  }
}

/** Chuyển đổi từ ConversationResponse của Backend sang Conversation của UI */
export function mapConversationResponse(
  raw: ConversationResponse,
  t?: (key: string, options?: { defaultValue?: string } | string) => string,
): Conversation {
  const isGroup = raw.kind === 'GROUP'
  const partner = raw.partner
  const defaultGroupName = t
    ? t('chat.defaultGroupName', 'Nhóm trò chuyện')
    : i18n.t('chat.defaultGroupName', { defaultValue: 'Nhóm trò chuyện' })
  const defaultUserName = t
    ? t('chat.defaultUserName', 'Người dùng Lemon')
    : i18n.t('chat.defaultUserName', { defaultValue: 'Người dùng Lemon' })
  const name = isGroup
    ? raw.title?.trim() || defaultGroupName
    : partner?.fullName || partner?.username || defaultUserName

  const dateToUse = raw.lastMessageAt || raw.createdAt

  return {
    id: raw.id,
    relationship: raw.relationship,
    name,
    preview: raw.lastMessagePreview || '',
    previewKind: 'text',
    time: formatTimeHHmm(dateToUse),
    unread: raw.unreadCount || 0,
    online: partner?.isOnline ?? false,
    isGroup,
    avatarUrl: raw.avatarUrl ?? null,
    memberCount: raw.memberCount,
    myRole: raw.myRole,
    joinGeneration: raw.joinGeneration,
    partnerId: partner?.id,
    partnerUsername: partner?.username,
    partnerBio: partner?.bio ?? null,
    partnerAvatar: isGroup ? (raw.avatarUrl ?? null) : partner?.avatarUrl,
    lastMessageSenderId: raw.lastMessageSenderId ?? null,
    lastMessageSenderName: raw.lastMessageSender?.fullName || raw.lastMessageSender?.username,
  }
}

/**
 * Rút gọn tên người dùng để hiển thị trong câu thông báo (ví dụ: "Hiệu đã gửi một file đính kèm.")
 * Tiếng Việt: lấy tên gọi (từ cuối cùng, ví dụ "Nguyễn Hiệu" -> "Hiệu", "Phạm Lan Nhi" -> "Nhi")
 * Tiếng Anh / Quốc tế: lấy First Name (từ đầu tiên, ví dụ "John Smith" -> "John")
 */
export function getShortName(fullName?: string | null, lang = 'vi'): string {
  if (!fullName) return ''
  const trimmed = fullName.trim()
  if (!trimmed) return ''
  const parts = trimmed.split(/\s+/)
  if (parts.length === 1) return parts[0]
  if (lang.startsWith('vi')) {
    return parts[parts.length - 1]
  }
  return parts[0]
}

export interface ConversationPreviewOptions {
  conversation: Conversation
  currentUserId?: string | null
  lang?: string
  t: (key: string, options?: Record<string, unknown>) => string
}

export interface ConversationPreviewResult {
  text: string
  isUnread: boolean
  isBold: boolean
  showBlueDot: boolean
}

/**
 * Tính toán hiển thị xem trước của hội thoại theo phong cách Messenger:
 * 1. Nếu có tin chưa đọc: Hiển thị "{count} tin nhắn mới" in đậm, kèm chấm tròn xanh dương bên phải.
 * 2. Nếu người vừa gửi là bạn: Hiển thị "Bạn: <nội dung>" (VI) hoặc "You: <content>" (EN).
 * 3. Khi gửi file/ảnh/video/audio: Hiển thị "Bạn đã gửi một file đính kèm." (VI) hoặc "[Tên] đã gửi một file đính kèm." (VI) / Tiếng Anh tương ứng.
 * 4. Nếu đã đọc: chữ mờ thường, không có chấm xanh.
 */
export function getConversationPreview({
  conversation,
  currentUserId,
  lang = 'vi',
  t,
}: ConversationPreviewOptions): ConversationPreviewResult {
  const { unread, preview, previewKind, lastMessageSenderId, name, isGroup } = conversation
  const isVietnamese = lang.startsWith('vi')

  // 1. Nếu có tin nhắn chưa đọc -> hiện số lượng tin nhắn mới + chấm xanh bên phải
  if (unread > 0) {
    const text = isVietnamese
      ? t('chat.newMessagesCount', { count: unread })
      : unread === 1
        ? t('chat.newMessageCountSingle')
        : t('chat.newMessagesCount', { count: unread })

    return {
      text,
      isUnread: true,
      isBold: true,
      showBlueDot: true,
    }
  }

  // 2. Không có tin nhắn hoặc cuộc trò chuyện mới
  if (!preview && previewKind === 'text') {
    return {
      text: !isGroup ? t('chat.newConnectionPreview') : '',
      isUnread: false,
      isBold: false,
      showBlueDot: false,
    }
  }

  // 3. Tin nhắn bị thu hồi
  if (preview === MESSAGE_REVOKED_PREVIEW_TOKEN || preview === 'Tin nhắn đã bị thu hồi') {
    return {
      text: t('chat.messageRevokedText'),
      isUnread: false,
      isBold: false,
      showBlueDot: false,
    }
  }

  // Xác định người gửi có phải là mình không
  const isMe = Boolean(
    (currentUserId && lastMessageSenderId && lastMessageSenderId === currentUserId) ||
    preview.startsWith('Bạn: ') ||
    preview.startsWith('You: '),
  )

  const shortName = getShortName(isGroup ? conversation.lastMessageSenderName : name, lang)

  // 4. Tin nhắn bày tỏ cảm xúc Story
  if (preview === STORY_REACTION_PREVIEW_TOKEN) {
    const text = isMe
      ? t('chat.youReactedStory')
      : t('chat.partnerReactedStory', { name: shortName })
    return {
      text,
      isUnread: false,
      isBold: false,
      showBlueDot: false,
    }
  }

  // 5. Tin nhắn đính kèm file (ảnh, video, audio, file)
  const isAttachment =
    preview === ATTACHMENT_PREVIEW_TOKEN ||
    preview === 'Đính kèm tệp' ||
    previewKind === 'photo' ||
    previewKind === 'file' ||
    previewKind === 'video' ||
    previewKind === 'audio'

  if (isAttachment) {
    const text = isMe
      ? t('chat.youSentAttachment')
      : t('chat.partnerSentAttachment', { name: shortName })

    return {
      text,
      isUnread: false,
      isBold: false,
      showBlueDot: false,
    }
  }

  // 6. Tin nhắn văn bản thông thường
  let cleanBody = preview
  if (cleanBody.startsWith('Bạn: ')) {
    cleanBody = cleanBody.slice(5)
  } else if (cleanBody.startsWith('You: ')) {
    cleanBody = cleanBody.slice(5)
  }

  const youPrefix = t('chat.youPrefix')
  const text = isMe
    ? `${youPrefix}${cleanBody}`
    : isGroup && shortName
      ? t('chat.groupMessagePreview', { name: shortName, message: cleanBody })
      : cleanBody

  return {
    text,
    isUnread: false,
    isBold: false,
    showBlueDot: false,
  }
}

/** Chuyển đổi từ MessageResponse của Backend sang ChatMessage của UI */
export function mapMessageResponse(raw: MessageResponse, currentUserId?: string): ChatMessage {
  const isRevoked = Boolean(raw.deletedAt)
  const isMe = currentUserId ? raw.senderId === currentUserId : false

  let uiKind: ChatMessage['kind'] = 'text'
  if (raw.kind === 'IMAGE') uiKind = 'photo'
  else if (raw.kind === 'CALL') uiKind = 'call'
  else if (raw.kind === 'VIDEO') uiKind = 'video'
  else if (raw.kind === 'AUDIO') uiKind = 'audio'
  else if (raw.kind === 'FILE') uiKind = 'file'
  else if (raw.attachments && raw.attachments.length > 0) {
    const firstKind = raw.attachments[0].kind
    if (firstKind === 'IMAGE') uiKind = 'photo'
    else if (firstKind === 'VIDEO') uiKind = 'video'
    else if (firstKind === 'AUDIO') uiKind = 'audio'
    else uiKind = 'file'
  }

  return {
    id: raw.id,
    fromMe: isMe,
    sender: raw.sender?.fullName || raw.sender?.username,
    senderId: raw.senderId,
    senderAvatarUrl: raw.sender?.avatarUrl,
    text: isRevoked ? '' : raw.body || '',
    kind: uiKind,
    call: raw.call,
    canEdit:
      isMe &&
      raw.kind === 'TEXT' &&
      !isRevoked &&
      !raw.id.startsWith('temp-') &&
      raw.sendState !== 'uncertain' &&
      raw.sendState !== 'failed',
    attachments: isRevoked ? undefined : raw.attachments,
    photoLabel: isRevoked ? undefined : raw.attachments?.[0]?.fileName,
    time: formatTimeHHmm(raw.createdAt),
    status:
      raw.sendState === 'uncertain'
        ? 'uncertain'
        : raw.sendState === 'failed'
          ? 'failed'
          : raw.id.startsWith('temp-')
            ? 'sending'
            : isMe
              ? 'sent'
              : undefined,
    reactions: isRevoked ? undefined : raw.reactions,
    isForwarded: isRevoked ? undefined : raw.isForwarded,
    storyId: isRevoked ? null : raw.storyId,
    storyPreview: isRevoked ? null : raw.storyPreview,
    storyInteraction: isRevoked
      ? undefined
      : raw.kind === 'STORY_REPLY'
        ? 'reply'
        : raw.kind === 'STORY_REACTION'
          ? 'reaction'
          : undefined,
    replyToId: isRevoked ? null : raw.replyToId,
    replyTarget: isRevoked ? null : raw.replyTarget,
    createdAt:
      typeof raw.createdAt === 'string' ? raw.createdAt : new Date(raw.createdAt).toISOString(),
    editedAt: raw.editedAt
      ? typeof raw.editedAt === 'string'
        ? raw.editedAt
        : new Date(raw.editedAt).toISOString()
      : null,
    deletedAt: raw.deletedAt
      ? typeof raw.deletedAt === 'string'
        ? raw.deletedAt
        : new Date(raw.deletedAt).toISOString()
      : null,
  }
}

/** Gom danh sách ChatMessage thành DayGroup[] theo ngày */
export function buildDayGroupsFromMessages(
  messages: ChatMessage[],
  todayLabel = 'Hôm nay',
): DayGroup[] {
  const groupMap = new Map<string, ChatMessage[]>()

  for (const msg of messages) {
    const label = formatDateLabel(msg.createdAt, todayLabel)
    const existing = groupMap.get(label)
    if (existing) {
      existing.push(msg)
    } else {
      groupMap.set(label, [msg])
    }
  }

  const result: DayGroup[] = []
  for (const [date, msgs] of groupMap.entries()) {
    result.push({ date, messages: msgs })
  }
  return result
}
