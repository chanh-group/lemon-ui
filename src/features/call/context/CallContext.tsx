import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { REALTIME_EVENTS, SOCKET_LIFECYCLE_EVENTS } from '@/domain/realtime/constants'
import { getChatSocket } from '@/lib/socket'
import { useAuth } from '@/features/auth/api'
import { queryKeys } from '@/infrastructure/query/keys'
import { callApi, isBenignCallStateError, sendBeaconCallTermination } from '../api/call.api'
import { playIncomingRingtone } from '../utils/callSounds'
import { openCallWindow } from '../utils/callWindow'
import { getCallPopup } from '../utils/callWindow'
import { isGroupCall } from '../types/group-call.types'
import {
  toUiMedia,
  type CallCancelledPayload,
  type CallEndedPayload,
  type CallIncomingPayload,
  type CallMedia,
  type CallMissedPayload,
} from '../types/call.types'

interface CallContextValue {
  incomingCall: CallIncomingPayload | null
  startCall: (params: {
    conversationId: string
    media: 'voice' | 'video' | CallMedia
    peerName?: string
    peerAvatar?: string | null
  }) => void
  acceptIncomingCall: (overrideMedia?: CallMedia) => void
  rejectIncomingCall: (reason?: string) => Promise<void>
  dismissIncomingCall: () => void
}

const CallContext = createContext<CallContextValue | null>(null)

export function CallProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { status, user } = useAuth()

  const [incomingCall, setIncomingCall] = useState<CallIncomingPayload | null>(null)
  const stopIncomingRingtoneRef = useRef<(() => void) | null>(null)
  const incomingCallRef = useRef<CallIncomingPayload | null>(null)
  const isReloadingRef = useRef(false)

  // Đồng bộ ref với state để các socket listener đọc được incomingCall hiện tại
  // mà không cần đăng ký lại listener mỗi khi incomingCall thay đổi
  useEffect(() => {
    incomingCallRef.current = incomingCall
  }, [incomingCall])

  const stopRingtone = useCallback(() => {
    if (stopIncomingRingtoneRef.current) {
      stopIncomingRingtoneRef.current()
      stopIncomingRingtoneRef.current = null
    }
  }, [])

  const dismissIncomingCall = useCallback(() => {
    stopRingtone()
    incomingCallRef.current = null
    setIncomingCall(null)
  }, [stopRingtone])

  // Bắt sự kiện phím reload (F5 / Ctrl+R / Cmd+R) để phân biệt giữa F5 reload và tắt tab
  useEffect(() => {
    const onReloadKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R'))) {
        isReloadingRef.current = true
      }
    }
    window.addEventListener('keydown', onReloadKeyDown)
    return () => window.removeEventListener('keydown', onReloadKeyDown)
  }, [])

  // Khi Callee tắt hẳn tab / trình duyệt (không phải F5 reload): gửi beacon reject ngay lập tức
  useEffect(() => {
    const handleWindowUnload = () => {
      if (typeof window !== 'undefined' && window.location.pathname.includes('/call/')) return
      if (isReloadingRef.current) return
      const current = incomingCallRef.current
      if (current?.callId) {
        sendBeaconCallTermination({
          callId: current.callId,
          action: 'reject',
          reason: 'CALLEE_OFFLINE',
        })
      }
    }

    window.addEventListener('pagehide', handleWindowUnload)
    window.addEventListener('beforeunload', handleWindowUnload)
    return () => {
      window.removeEventListener('pagehide', handleWindowUnload)
      window.removeEventListener('beforeunload', handleWindowUnload)
    }
  }, [])

  // Phục hồi cuộc gọi đang đổ chuông khi Callee F5 reload trang
  useEffect(() => {
    if (status !== 'authenticated') return
    // Cửa sổ đàm thoại riêng biệt (/call/...) không phục hồi modal cuộc gọi đến
    if (typeof window !== 'undefined' && window.location.pathname.includes('/call/')) return
    let isMounted = true

    void (async () => {
      try {
        const active = await callApi.getActiveCall()
        if (!isMounted || !active) return

        // Nếu cuộc gọi đang ở trạng thái RINGING hoặc INITIATED và người dùng hiện tại là Callee:
        // khôi phục lại modal IncomingCall và phát lại nhạc chuông cuộc gọi đến
        if (
          (active.status === 'RINGING' || active.status === 'INITIATED') &&
          active.id &&
          active.callerId !== user?.id
        ) {
          setIncomingCall({
            callId: active.id,
            conversationId: active.conversationId,
            caller: {
              id: active.callerId,
              username: active.caller?.username || '',
              fullName: active.caller?.fullName || null,
              avatarUrl: active.caller?.avatarUrl || null,
            },
            media: active.media,
          })
          stopRingtone()
          stopIncomingRingtoneRef.current = playIncomingRingtone()
        }
      } catch (err) {
        console.warn('Failed to restore active incoming call on mount:', err)
      }
    })()

    return () => {
      isMounted = false
    }
  }, [status, stopRingtone, user?.id])

  // Lắng nghe các tín hiệu cuộc gọi đến trên Socket.IO
  useEffect(() => {
    if (status !== 'authenticated') return
    // Cửa sổ đàm thoại riêng biệt (/call/...) không nhận modal cuộc gọi đến
    if (typeof window !== 'undefined' && window.location.pathname.includes('/call/')) return
    const socket = getChatSocket()

    const onHistoryUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.calls.history })
    }

    const onTimelineUpdated = (event: { conversationId: string }) => {
      if (isGroupCall(event)) return
      void queryClient.invalidateQueries({
        queryKey: queryKeys.chat.messages(event.conversationId),
      })
      onHistoryUpdated()
    }

    const onConnect = () => {
      onHistoryUpdated()
      void queryClient.invalidateQueries({ queryKey: queryKeys.chat.messagesRoot })
    }

    const onIncoming = (payload: CallIncomingPayload) => {
      if (isGroupCall(payload)) return
      setIncomingCall(payload)
      stopRingtone()
      stopIncomingRingtoneRef.current = playIncomingRingtone()
    }

    const onCancelled = (payload: CallCancelledPayload) => {
      // Chỉ tắt modal cuộc gọi đến nếu event này thuộc về đúng cuộc gọi đang rung
      if (incomingCallRef.current && payload.callId !== incomingCallRef.current.callId) {
        return
      }
      dismissIncomingCall()
      toast.info(t('chat.callEndedCancelled'))
    }

    const onMissed = (payload: CallMissedPayload) => {
      if (incomingCallRef.current && payload.callId !== incomingCallRef.current.callId) {
        return
      }
      dismissIncomingCall()
      toast.info(t('chat.missedCallNotice', { reason: payload.reason }))
    }

    const onEnded = (payload: CallEndedPayload) => {
      if (isGroupCall(payload)) return
      if (incomingCallRef.current && payload.callId !== incomingCallRef.current.callId) {
        return
      }
      dismissIncomingCall()
    }

    socket.on(REALTIME_EVENTS.CALL_INCOMING, onIncoming)
    socket.on(REALTIME_EVENTS.CALL_HISTORY_UPDATED, onHistoryUpdated)
    socket.on(REALTIME_EVENTS.CALL_TIMELINE_UPDATED, onTimelineUpdated)
    socket.on(SOCKET_LIFECYCLE_EVENTS.CONNECT, onConnect)
    socket.on(REALTIME_EVENTS.CALL_CANCELLED, onCancelled)
    socket.on(REALTIME_EVENTS.CALL_MISSED, onMissed)
    socket.on(REALTIME_EVENTS.CALL_ENDED, onEnded)

    return () => {
      socket.off(REALTIME_EVENTS.CALL_INCOMING, onIncoming)
      socket.off(REALTIME_EVENTS.CALL_HISTORY_UPDATED, onHistoryUpdated)
      socket.off(REALTIME_EVENTS.CALL_TIMELINE_UPDATED, onTimelineUpdated)
      socket.off(SOCKET_LIFECYCLE_EVENTS.CONNECT, onConnect)
      socket.off(REALTIME_EVENTS.CALL_CANCELLED, onCancelled)
      socket.off(REALTIME_EVENTS.CALL_MISSED, onMissed)
      socket.off(REALTIME_EVENTS.CALL_ENDED, onEnded)
      stopRingtone()
    }
  }, [dismissIncomingCall, queryClient, status, stopRingtone, t])

  // Lắng nghe tín hiệu giải phóng cuộc gọi từ popup window qua postMessage
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== getCallPopup()) return
      if (event.data?.type === 'LEMON_CALL_TERMINATE' && event.data.callId) {
        const { callId, action, reason } = event.data
        if (action === 'cancel') {
          void callApi.cancelCall(callId)
        } else if (action === 'end') {
          void callApi.endCall(callId, reason || 'WINDOW_CLOSED')
        }
      }
    }

    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  const startCall = useCallback(
    ({
      conversationId,
      media,
      peerName,
      peerAvatar,
    }: {
      conversationId: string
      media: 'voice' | 'video' | CallMedia
      peerName?: string
      peerAvatar?: string | null
    }) => {
      const uiMedia = toUiMedia(media)
      const win = openCallWindow(
        conversationId,
        {
          media: uiMedia,
          state: 'ringing',
          peerName,
          peerAvatar,
        },
        () => {
          toast.warning(
            t(
              'chat.popupBlockedNotice',
              'Trình duyệt đã chặn cửa sổ cuộc gọi. Vui lòng cho phép popup để đàm thoại.',
            ),
          )
        },
      )

      if (win) {
        // Fallback guard trên tab chính: nếu popup bị đóng đột ngột (nút X / crash),
        // kiểm tra và dọn dẹp cuộc gọi còn kẹt ở trạng thái đổ chuông
        const checkInterval = window.setInterval(() => {
          if (win.closed) {
            window.clearInterval(checkInterval)
            void (async () => {
              try {
                const active = await callApi.getActiveCall()
                if (
                  active &&
                  (active.status === 'RINGING' || active.status === 'INITIATED') &&
                  active.conversationId === conversationId
                ) {
                  await callApi.cancelCall(active.id)
                }
              } catch {
                // ignore
              }
            })()
          }
        }, 1000)

        window.setTimeout(() => window.clearInterval(checkInterval), 60000)
      }
    },
    [t],
  )

  const acceptIncomingCall = useCallback(
    (overrideMedia?: CallMedia) => {
      if (!incomingCall) return
      const existing = getCallPopup()
      if (existing) {
        existing.focus()
        toast.info(t('groupCall.busy'))
        return
      }

      const targetMedia = overrideMedia || incomingCall.media
      const uiMedia = toUiMedia(targetMedia)
      const convId = incomingCall.conversationId
      const cId = incomingCall.callId
      const pName = incomingCall.caller.fullName || incomingCall.caller.username
      const pAvatar = incomingCall.caller.avatarUrl

      // Mở cửa sổ mới cho cuộc gọi TRƯỚC khi tắt chuông và xóa incoming modal
      const win = openCallWindow(
        convId,
        {
          media: uiMedia,
          state: 'active',
          callId: cId,
          peerName: pName,
          peerAvatar: pAvatar,
        },
        () => {
          toast.warning(
            t(
              'chat.popupBlockedNotice',
              'Trình duyệt đã chặn cửa sổ cuộc gọi. Vui lòng cho phép popup để đàm thoại.',
            ),
          )
        },
      )

      // Nếu popup bị chặn (win === null), KHÔNG xóa modal và KHÔNG tắt chuông
      // để người dùng cho phép popup và bấm lại Chấp nhận
      if (!win) {
        return
      }

      stopRingtone()
      setIncomingCall(null)
    },
    [incomingCall, stopRingtone, t],
  )

  const rejectIncomingCall = useCallback(
    async (reason = 'USER_DECLINED') => {
      if (!incomingCall) return
      const callId = incomingCall.callId
      dismissIncomingCall()

      try {
        await callApi.rejectCall(callId, reason)
      } catch (err) {
        console.warn('Reject call error:', err)
        if (!isBenignCallStateError(err)) toast.error(t('common.error'))
      }
    },
    [dismissIncomingCall, incomingCall, t],
  )

  return (
    <CallContext.Provider
      value={{
        incomingCall,
        startCall,
        acceptIncomingCall,
        rejectIncomingCall,
        dismissIncomingCall,
      }}
    >
      {children}
    </CallContext.Provider>
  )
}

export function useCall(): CallContextValue {
  const context = useContext(CallContext)
  if (!context) {
    throw new Error('useCall must be used within a CallProvider')
  }
  return context
}
