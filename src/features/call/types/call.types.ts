import type { RelationshipSnapshot } from '@/features/friend/types/relationship.types'
import { CALL_STATUS, CALL_MEDIA, CALL_END_REASON } from '@/features/call/constants'
export interface CallEntry {
  relationship?: RelationshipSnapshot
  id: string
  conversationId: string
  peerId: string
  name: string
  avatarUrl?: string | null
  direction: 'incoming' | 'outgoing'
  outcome: 'answered' | 'missed' | 'cancelled' | 'rejected' | 'failed' | 'ongoing'
  kind: 'voice' | 'video'
  callKind?: 'DIRECT' | 'GROUP'
  groupOpen?: boolean
  startedAt: string
  answeredAt: string | null
  durationSecs: number
}

export type CallMedia = (typeof CALL_MEDIA)[keyof typeof CALL_MEDIA]

export type CallStatus = (typeof CALL_STATUS)[keyof typeof CALL_STATUS]

export interface LiveKitConnectionDetails {
  serverUrl: string
  room: string
  token: string
}

export interface CallResponse {
  relationship?: RelationshipSnapshot
  id: string
  conversationId: string
  callerId: string
  calleeId?: string | null
  media: CallMedia
  status: CallStatus
  startedAt: string
  answeredAt: string | null
  endedAt: string | null
  durationSecs: number
  endReason?: string | null
  caller?: {
    id: string
    username: string
    fullName?: string | null
    avatarUrl?: string | null
  }
  callee?: {
    id: string
    username: string
    fullName?: string | null
    avatarUrl?: string | null
  }
  livekit?: LiveKitConnectionDetails
}

export type InitiateCallResponse = Omit<CallResponse, 'livekit'>

export type AcceptCallResponse = CallResponse & {
  status: typeof CALL_STATUS.ACCEPTED
  livekit: LiveKitConnectionDetails
}

export type CallTokenResponse = LiveKitConnectionDetails

export interface ActiveCallResponse {
  call: CallResponse | null
}

export interface CallListResponse {
  items: import('./group-call.types').AnyCallResponse[]
  hasMore: boolean
  nextCursor?: string | null
}

export interface CallIncomingPayload {
  callId: string
  conversationId: string
  caller: {
    id: string
    username: string
    fullName?: string | null
    avatarUrl?: string | null
  }
  media: CallMedia
}

export interface CallAcceptedPayload {
  callId: string
  acceptedBy: string
  answeredAt: string
  livekit?: LiveKitConnectionDetails
}

export interface CallRejectedPayload {
  callId: string
  rejectedBy: string
  reason?: string
}

export interface CallCancelledPayload {
  callId: string
  cancelledBy: string
}

/**
 * Lý do kết thúc cuộc gọi do BE gửi qua socket.
 * `DISCONNECTED_TIMEOUT`: đối phương ngắt kết nối (tắt tab / mất mạng) trong lúc đổ chuông hoặc đang đàm thoại.
 * `(string & {})` giữ cho type vẫn chấp nhận các lý do khác từ BE mà không mất autocomplete.
 */
export type CallEndReasonValue =
  | (typeof CALL_END_REASON)[keyof typeof CALL_END_REASON]
  | (string & {})

export interface CallMissedPayload {
  callId: string
  callerId: string
  media: CallMedia
  reason: CallEndReasonValue
}

export interface CallEndedPayload {
  callId: string
  endedBy: string
  reason: CallEndReasonValue
  durationSecs: number
}

export interface CallUserDisconnectedPayload {
  callId: string
  userId: string
}

export interface CallUserReconnectedPayload {
  callId: string
  userId: string
}

export type CallClientPhase = 'idle' | 'outgoing' | 'incoming' | 'active' | 'reconnecting' | 'ended'

export function toApiMedia(media: 'voice' | 'video' | CallMedia): CallMedia {
  return media.toUpperCase() === CALL_MEDIA.VIDEO ? CALL_MEDIA.VIDEO : CALL_MEDIA.VOICE
}

export function toUiMedia(media: CallMedia | 'voice' | 'video'): 'voice' | 'video' {
  return media.toLowerCase() === 'video' ? 'video' : 'voice'
}
