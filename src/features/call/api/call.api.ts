import { CALL_REJECT_REASON, CALL_END_REQUEST_REASON } from '@/features/call/constants'
import { api, API_BASE_URL } from '@/infrastructure/api/client'
import { ERROR_CODES } from '@/infrastructure/api/error-codes'
import { ApiError } from '@/infrastructure/api/errors'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { isGroupCall, groupCallSnapshotSchema } from '../types/group-call.types'
import { getChatSocket } from '@/lib/socket'
import type {
  AcceptCallResponse,
  ActiveCallResponse,
  CallListResponse,
  CallMedia,
  CallResponse,
  CallTokenResponse,
  InitiateCallResponse,
} from '../types/call.types'

function deleteCallHistory(path: string) {
  const socketId = getChatSocket().id
  return socketId
    ? api.delete(path, { headers: { 'x-call-history-socket-id': socketId } })
    : api.delete(path)
}

/**
 * Gửi yêu cầu giải phóng cuộc gọi (cancel / end) bằng fetch keepalive: true.
 * Đảm bảo request vẫn được trình duyệt hoàn tất kể cả khi cửa sổ / tab bị đóng đột ngột (nút X / Alt+F4).
 */
export function sendBeaconCallTermination(params: {
  callId: string
  action: 'cancel' | 'end' | 'reject'
  reason?: string
}): void {
  if (typeof window === 'undefined' || !params.callId) return

  const token = useAuthStore.getState().accessToken
  const endpoint = `${API_BASE_URL}/calls/${params.callId}/${params.action}`
  const body =
    params.action === 'cancel'
      ? undefined
      : JSON.stringify({
          reason:
            params.reason ||
            (params.action === 'reject'
              ? CALL_REJECT_REASON.CALLEE_OFFLINE
              : CALL_END_REQUEST_REASON.WINDOW_CLOSED),
        })

  const reportFailure = () => {
    console.debug('Call termination request failed', { action: params.action })
  }
  try {
    void fetch(endpoint, {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body,
    }).catch(reportFailure)
  } catch {
    reportFailure()
  }
}

export const callApi = {
  /** Khởi tạo cuộc gọi thoại / video mới */
  initiateCall: async (data: {
    conversationId: string
    media: CallMedia
  }): Promise<InitiateCallResponse> => {
    const res = await api.post<InitiateCallResponse>('/calls', data)
    return res.data
  },

  /** Người nhận chấp nhận cuộc gọi */
  acceptCall: async (callId: string): Promise<AcceptCallResponse> => {
    const res = await api.post<AcceptCallResponse>(`/calls/${callId}/accept`)
    return res.data
  },

  /** Lấy JWT token để kết nối LiveKit SFU */
  getCallToken: async (callId: string): Promise<CallTokenResponse> => {
    const res = await api.get<CallTokenResponse>(`/calls/${callId}/token`)
    return res.data
  },

  /** Lấy thông tin cuộc gọi đang hoạt động (phục vụ F5 reload recovery) */
  getActiveCall: async (): Promise<CallResponse | null> => {
    const res = await api.get<ActiveCallResponse>('/calls/active', {
      params: { _t: Date.now() },
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    })
    return res.data?.call ?? null
  },

  /** Lấy thông tin chi tiết cuộc gọi theo ID */
  getCallById: async (callId: string): Promise<CallResponse> => {
    const res = await api.get<CallResponse>(`/calls/${callId}`)
    return res.data
  },

  /** Lấy danh sách lịch sử cuộc gọi của người dùng hiện tại */
  listCalls: async (params?: {
    cursor?: string
    limit?: number
    conversationId?: string
  }): Promise<CallListResponse> => {
    const res = await api.get<CallListResponse>('/calls', { params })
    return {
      ...res.data,
      items: res.data.items.map((call) =>
        isGroupCall(call) ? groupCallSnapshotSchema.parse(call) : call,
      ),
    }
  },

  /** Hide one call from this user's call history only. */
  deleteHistoryEntry: async (callId: string): Promise<void> => {
    await deleteCallHistory(`/calls/${callId}/history`)
  },

  clearHistory: async (): Promise<void> => {
    await deleteCallHistory('/calls/history')
  },

  /** Lấy lịch sử cuộc gọi trong một hội thoại cụ thể */
  listConversationCalls: async (
    conversationId: string,
    params?: { cursor?: string; limit?: number },
  ): Promise<CallListResponse> => {
    const res = await api.get<CallListResponse>(`/conversations/${conversationId}/calls`, {
      params,
    })
    return res.data
  },

  /** Người nhận từ chối cuộc gọi */
  rejectCall: async (callId: string, reason?: string): Promise<CallResponse> => {
    const res = await api.post<CallResponse>(`/calls/${callId}/reject`, { reason })
    return res.data
  },

  /** Người gọi hủy cuộc gọi trước khi đối phương trả lời */
  cancelCall: async (callId: string): Promise<CallResponse> => {
    const res = await api.post<CallResponse>(`/calls/${callId}/cancel`)
    return res.data
  },

  /** Kết thúc cuộc gọi đang diễn ra */
  endCall: async (
    callId: string,
    reason: string = CALL_END_REQUEST_REASON.NORMAL,
  ): Promise<CallResponse> => {
    const res = await api.post<CallResponse>(`/calls/${callId}/end`, { reason })
    return res.data
  },
}

/**
 * Call đã ở trạng thái terminal (đối phương vừa end/cancel/reject trước mình) —
 * backend ném CALL_INVALID_STATE / CALL_NOT_FOUND. Race vô hại, không báo lỗi
 * cho người dùng (giống Signal: signaling đến muộn chỉ log và bỏ qua).
 */
export function isBenignCallStateError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === ERROR_CODES.CALL_INVALID_STATE || error.code === ERROR_CODES.CALL_NOT_FOUND)
  )
}
