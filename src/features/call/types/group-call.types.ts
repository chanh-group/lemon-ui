import { CALL_MEDIA } from '@/features/call/constants'
import { z } from 'zod'
import type { CallResponse } from './call.types'

const timestamp = z.iso.datetime({ offset: true })
const user = z.object({
  id: z.uuid(),
  username: z.string(),
  fullName: z.string().nullable(),
  avatarUrl: z.string().nullable(),
})
export const groupParticipantStateSchema = z.enum([
  'INVITED',
  'ACCEPTED',
  'JOINED',
  'DECLINED',
  'MISSED',
  'RECONNECTING',
  'LEFT',
])
export const groupCallSummarySchema = z.object({
  kind: z.literal('GROUP'),
  callId: z.uuid(),
  conversationId: z.uuid(),
  status: z.enum(['GROUP_INIT', 'GROUP_ACTIVE', 'COMPLETED']),
  media: z.enum(CALL_MEDIA),
  callerId: z.uuid(),
  joinedCount: z.number().int().nonnegative(),
  hostUserId: z.uuid().nullable(),
  placeholderMessageId: z.uuid(),
  startedAt: timestamp,
  answeredAt: timestamp.nullable(),
  endedAt: timestamp.nullable(),
  endReason: z
    .enum([
      'HOST_ENDED',
      'NO_ANSWER_TIMEOUT',
      'CANCELLED_BEFORE_ACTIVE',
      'INSUFFICIENT_PARTICIPANTS',
      'MAX_DURATION',
      'GROUP_DISBANDED',
      'SYSTEM_FAILURE',
    ])
    .nullable(),
  durationSecs: z.number().int().nonnegative(),
})
export const groupCallSnapshotSchema = groupCallSummarySchema
  .extend({
    id: z.uuid(),
    calleeId: z.null(),
    caller: user,
    roster: z.array(
      user.omit({ id: true }).extend({
        userId: z.uuid(),
        state: groupParticipantStateSchema,
        isHost: z.boolean(),
        joinAttemptId: z.uuid().nullable(),
        invitedAt: timestamp,
        acceptedAt: timestamp.nullable(),
        joinedAt: timestamp.nullable(),
        leftAt: timestamp.nullable(),
      }),
    ),
    myState: groupParticipantStateSchema.nullable(),
    myJoinAttemptId: z.uuid().nullable(),
    joinEligibility: z.enum([
      'ALLOWED',
      'ALREADY_PARTICIPATING',
      'BUSY',
      'NOT_INVITED',
      'NOT_MEMBER',
      'CALL_ENDED',
    ]),
    serverTime: timestamp,
    ringExpiresAt: timestamp.optional(),
    reconnectExpiresAt: timestamp.optional(),
  })
  .refine((value) => value.id === value.callId, 'Mismatched call IDs')

export const livekitDetailsSchema = z.object({
  serverUrl: z.string(),
  room: z.string(),
  token: z.string(),
})
export type GroupCallSnapshot = z.infer<typeof groupCallSnapshotSchema>
export type GroupCallSummary = z.infer<typeof groupCallSummarySchema>
export type GroupCallRosterMember = GroupCallSnapshot['roster'][number]
export type GroupParticipantState = z.infer<typeof groupParticipantStateSchema>
export type GroupCallStatus = GroupCallSnapshot['status']
export type GroupCallEndReason = NonNullable<GroupCallSnapshot['endReason']>
export type AnyCallResponse = CallResponse | GroupCallSnapshot
export type GroupCallIntent = 'start' | 'accept' | 'join' | 'resume'
export interface GroupJoinRequest {
  joinAttemptId: string
  previousJoinAttemptId: string | null
}
export interface GroupLeaveRequest {
  joinAttemptId: string
  reason: 'USER_LEAVE' | 'WINDOW_CLOSED'
}
export type GroupMediaState = 'CONNECTED' | 'RECONNECTING' | 'DISCONNECTED'
export interface GroupMediaStateRequest {
  callId: string
  joinAttemptId: string
  connectionState: GroupMediaState
}
export const groupIncomingSchema = z.object({
  kind: z.literal('GROUP'),
  callId: z.uuid(),
  conversationId: z.uuid(),
  caller: user,
  media: z.enum(CALL_MEDIA),
  ringExpiresAt: timestamp,
  placeholderMessageId: z.uuid(),
})
export type GroupIncomingPayload = z.infer<typeof groupIncomingSchema>
export const groupEventSchema = z.object({
  kind: z.literal('GROUP'),
  callId: z.uuid(),
  conversationId: z.uuid(),
  userId: z.uuid().optional(),
  joinAttemptId: z.uuid().nullable().optional(),
  joinedCount: z.number().int().nonnegative().optional(),
  hostUserId: z.uuid().nullable().optional(),
  joinedAt: timestamp.optional(),
  reconnectExpiresAt: timestamp.optional(),
  status: z.enum(['GROUP_INIT', 'GROUP_ACTIVE', 'COMPLETED']).optional(),
  endReason: z.string().optional(),
  durationSecs: z.number().optional(),
  endedAt: timestamp.optional(),
  placeholderMessageId: z.uuid().optional(),
})
export type GroupEventPayload = z.infer<typeof groupEventSchema>
export const callMediaStateAckSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ call: groupCallSnapshotSchema }) }),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }) }),
])
export type CallMediaStateAck = z.infer<typeof callMediaStateAckSchema>
export interface CallSyncResponse {
  activeCall: AnyCallResponse | null
  invitations: GroupCallSnapshot[]
  calls: GroupCallSnapshot[]
  unavailableCallIds: string[]
  serverTime: string
}
export function isGroupCall(value: unknown): value is GroupCallSnapshot {
  return typeof value === 'object' && value !== null && 'kind' in value && value.kind === 'GROUP'
}
export function isParticipating(call: GroupCallSnapshot): boolean {
  return (
    call.status !== 'COMPLETED' &&
    ['ACCEPTED', 'JOINED', 'RECONNECTING'].includes(call.myState ?? '')
  )
}
