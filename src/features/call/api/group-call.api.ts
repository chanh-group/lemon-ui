import type { CallMedia } from '@/features/call/types/call.types'
import { z } from 'zod'
import { api, API_BASE_URL } from '@/infrastructure/api/client'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { GROUP_CALL } from '../constants'
import {
  groupCallSnapshotSchema,
  livekitDetailsSchema,
  isGroupCall,
  type AnyCallResponse,
  type CallSyncResponse,
  type GroupJoinRequest,
  type GroupLeaveRequest,
} from '../types/group-call.types'

const syncSchema = z.object({
  activeCall: z.unknown().nullable(),
  invitations: z.array(groupCallSnapshotSchema),
  calls: z.array(groupCallSnapshotSchema),
  unavailableCallIds: z.array(z.uuid()),
  serverTime: z.string(),
})
const readConfig = { timeout: GROUP_CALL.SYNC_TIMEOUT_MS, headers: { 'Cache-Control': 'no-cache' } }
async function join(callId: string, action: 'join' | 'accept', body: GroupJoinRequest) {
  z.uuid().parse(body.joinAttemptId)
  z.uuid().nullable().parse(body.previousJoinAttemptId)
  const { data } = await api.post(`/calls/${callId}/${action}`, body, readConfig)
  // Strip credentials before publishing a snapshot to context/query cache.
  return {
    call: groupCallSnapshotSchema.parse(data),
    livekit: livekitDetailsSchema.parse(data.livekit),
  }
}
export const groupCallApi = {
  async detail(callId: string): Promise<AnyCallResponse> {
    const { data } = await api.get(`/calls/${callId}`, readConfig)
    return isGroupCall(data) ? groupCallSnapshotSchema.parse(data) : data
  },
  async start(conversationId: string, media: CallMedia) {
    const { data } = await api.post('/calls', { conversationId, media }, readConfig)
    return groupCallSnapshotSchema.parse(data)
  },
  accept: (callId: string, body: GroupJoinRequest) => join(callId, 'accept', body),
  join: (callId: string, body: GroupJoinRequest) => join(callId, 'join', body),
  async token(callId: string, joinAttemptId: string) {
    const { data } = await api.get(`/calls/${callId}/token`, {
      ...readConfig,
      params: { joinAttemptId },
    })
    return livekitDetailsSchema.parse(data)
  },
  async snapshot(callId: string) {
    const { data } = await api.get(`/calls/${callId}`, readConfig)
    return groupCallSnapshotSchema.parse(data)
  },
  async active(): Promise<AnyCallResponse | null> {
    const { data } = await api.get('/calls/active', { ...readConfig, params: { _t: Date.now() } })
    return isGroupCall(data.call) ? groupCallSnapshotSchema.parse(data.call) : (data.call ?? null)
  },
  async sync(knownCallIds: string[] = []): Promise<CallSyncResponse> {
    const ids = [...new Set(knownCallIds)].slice(0, GROUP_CALL.MAX_KNOWN_IDS)
    ids.forEach((id) => z.uuid().parse(id))
    const { data } = await api.get('/calls/sync', {
      ...readConfig,
      params: { knownCallIds: ids.join(',') },
    })
    const result = syncSchema.parse(data)
    return {
      ...result,
      activeCall: isGroupCall(result.activeCall)
        ? groupCallSnapshotSchema.parse(result.activeCall)
        : (result.activeCall as AnyCallResponse | null),
    }
  },
  async leave(callId: string, body: GroupLeaveRequest) {
    const { data } = await api.post(`/calls/${callId}/leave`, body, readConfig)
    return groupCallSnapshotSchema.parse(data)
  },
  async reject(callId: string) {
    const { data } = await api.post(
      `/calls/${callId}/reject`,
      { reason: 'USER_DECLINED' },
      readConfig,
    )
    return groupCallSnapshotSchema.parse(data)
  },
  async end(callId: string, action: 'end' | 'cancel' = 'end') {
    const { data } = await api.post(`/calls/${callId}/${action}`, {}, readConfig)
    return groupCallSnapshotSchema.parse(data)
  },
}
export function keepaliveGroupLeave(callId: string, joinAttemptId: string) {
  keepaliveGroupAction(callId, 'leave', { joinAttemptId, reason: 'WINDOW_CLOSED' })
}
export function keepaliveGroupReject(callId: string) {
  keepaliveGroupAction(callId, 'reject', { reason: 'CALLEE_OFFLINE' })
}
function keepaliveGroupAction(callId: string, action: 'leave' | 'reject', body: object) {
  const token = useAuthStore.getState().accessToken
  if (!token) return
  try {
    void fetch(`${API_BASE_URL}/calls/${callId}/${action}`, {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    }).catch(() => undefined)
  } catch {
    /* Socket controller disconnect and BE deadlines are the fallback. */
  }
}
