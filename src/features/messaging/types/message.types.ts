import type { StoryPreview } from '@/features/story/types/story.types'
import type { CallMedia, CallStatus } from '@/features/call/types/call.types'
import type { GroupCallSummary } from '@/features/call/types/group-call.types'

export interface DirectCallMessageDetails {
  id: string
  callerId: string
  calleeId: string
  media: CallMedia
  status: CallStatus
  startedAt: string
  answeredAt: string | null
  endedAt: string | null
  endReason: string | null
  durationSecs: number
}

export type CallMessageDetails =
  | DirectCallMessageDetails
  | (Omit<GroupCallSummary, 'callId' | 'conversationId'> & { id: string; calleeId: null })

export interface MessageAttachmentItem {
  id: string
  kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE'
  fileName: string
  mimeType: string
  sizeBytes: number
  width?: number | null
  height?: number | null
  durationMs?: number | null
  previewUrl: string
  downloadUrl: string
}

/** BE returns emoji groups newest-first, based on their most recent remaining reaction. */
export interface MessageReactionItem {
  emoji: string
  count: number
  userIds: string[]
}

export interface ChatMessage {
  id: string
  fromMe: boolean
  sender?: string
  senderId?: string
  senderAvatarUrl?: string | null
  text?: string
  kind: 'text' | 'photo' | 'video' | 'audio' | 'file' | 'gif' | 'sticker' | 'call'
  call?: CallMessageDetails
  canEdit?: boolean
  photoLabel?: string
  attachments?: MessageAttachmentItem[]
  time: string
  status?: 'sent' | 'read' | 'sending' | 'failed' | 'uncertain'
  reactions?: MessageReactionItem[]
  isForwarded?: boolean
  storyId?: string | null
  storyPreview?: StoryPreview | null
  /** `reply` / `reaction` for story messages; undefined for normal messages. */
  storyInteraction?: 'reply' | 'reaction'
  replyToId?: string | null
  replyTarget?: MessageReplyTarget | null
  createdAt?: string
  editedAt?: string | null
  deletedAt?: string | null
}

export interface DayGroup {
  date: string
  messages: ChatMessage[]
}

export interface MessageResponse {
  id: string
  conversationId: string
  senderId: string
  sender?: { id: string; username: string; fullName: string; avatarUrl: string | null }
  kind:
    | 'TEXT'
    | 'IMAGE'
    | 'VIDEO'
    | 'AUDIO'
    | 'FILE'
    | 'SYSTEM'
    | 'STORY_REPLY'
    | 'STORY_REACTION'
    | 'CALL'
  callId?: string | null
  call?: CallMessageDetails
  body: string | null
  replyToId: string | null
  replyTarget?: MessageReplyTarget | null
  storyId?: string | null
  storyPreview?: StoryPreview | null
  clientMsgId?: string | null
  sendState?: 'uncertain' | 'failed'
  retryPayload?: SendMessageDto
  retryAttempt?: SendMessageArg
  attachments?: MessageAttachmentItem[]
  reactions?: MessageReactionItem[]
  isForwarded?: boolean
  createdAt: string
  editedAt: string | null
  deletedAt: string | null
}

export type ReplyContentCategory = 'MESSAGE' | 'ATTACHMENT' | 'VOICE' | 'STORY' | 'UNKNOWN'

export interface ReplyAttachmentPreview {
  id: string
  kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE'
  fileName: string
  mimeType: string
  width?: number | null
  height?: number | null
  durationMs?: number | null
  previewUrl?: string
}

export interface MessageReplyTarget {
  id: string
  senderId: string
  sender?: { id: string; username: string; fullName: string; avatarUrl: string | null }
  kind: MessageResponse['kind']
  body: string | null
  deletedAt: string | null
  attachments?: MessageAttachmentItem[]
  storyPreview?: StoryPreview | null
  contentCategory?: ReplyContentCategory
  previewAttachment?: ReplyAttachmentPreview
}

export type ReplyTargetResponse = MessageReplyTarget

export interface MessageTimelineResponse {
  items: MessageResponse[]
  nextCursor?: string
  syncCursor?: string
  createdIds?: string[]
  removedIds?: string[]
  resetRequired?: boolean
  hasMore: boolean
}

export interface MessageAttachmentInput {
  objectKey: string
  fileName: string
  mimeType: string
  sizeBytes: number
  kind?: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE'
  width?: number
  height?: number
  durationMs?: number
  checksum?: string
}

export interface SendMessagePendingFile {
  id: string
  file: File
  clientMsgId?: string
  previewUrl?: string
  durationMs?: number
  uploadedAttachment?: MessageAttachmentInput
}

export interface SendMessageArg {
  body?: string
  kind?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'SYSTEM'
  attachments?: MessageAttachmentInput[]
  pendingFiles?: SendMessagePendingFile[]
  isForwarded?: boolean
  sourceMessageId?: string
  replyToId?: string | null
  targetConversationId?: string
  clientMsgId?: string
  onUploadProgress?: (percent: number | null) => void
}

export interface SendMessageDto {
  body?: string
  clientMsgId: string
  replyToId?: string | null
  kind?: 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'SYSTEM'
  attachments?: MessageAttachmentInput[]
  isForwarded?: boolean
  sourceMessageId?: string
}

export interface MessageReactionPayload {
  messageId: string
  conversationId: string
  userId: string
  emoji: string
  reactions: MessageReactionItem[]
}

export interface TypingEventPayload {
  conversationId: string
  userId: string
  isTyping: boolean
}

export interface ReadUpdatedPayload {
  conversationId: string
  userId: string
  lastReadMessageId: string
  readAt: string
}

export interface MessageRevokedPayload {
  id: string
  conversationId: string
  deletedAt: string
}
