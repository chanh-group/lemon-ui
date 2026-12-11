import { CALL_TERMINAL_EVENT_CACHE_LIMIT } from '@/config/constants'
import { CALL_STATUS, CALL_REJECT_REASON, CALL_END_REQUEST_REASON } from '@/features/call/constants'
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
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { queryKeys } from '@/infrastructure/query/keys'
import { callApi, isBenignCallStateError, sendBeaconCallTermination } from '../api/call.api'
import { playIncomingRingtone } from '../utils/callSounds'
import {
  CALL_WINDOW_LOAD_FAILED,
  CALL_WINDOW_READY,
  getCallPopup,
  openCallWindow,
} from '../utils/callWindow'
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
  isOpeningIncomingCall: boolean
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

interface PendingIncomingWindow {
  callId: string
  popup: Window
  closedCheck: number
}

interface IncomingCallRecovery {
  endedCalls: Set<string>
  receivedIncomingCall: boolean
  disconnected: boolean
}

function rememberTerminalCall(ids: Set<string>, callId: string) {
  ids.add(callId)
  if (ids.size > CALL_TERMINAL_EVENT_CACHE_LIMIT) ids.delete(ids.values().next().value!)
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { status, userId } = useAuth()

  const endedCallsRef = useRef(new Set<string>())
  const authGeneration = useAuthStore((state) => state.generation)
  useEffect(() => {
    endedCallsRef.current.clear()
  }, [authGeneration])
  const [incomingCall, setIncomingCall] = useState<CallIncomingPayload | null>(null)
  const [openingCallId, setOpeningCallId] = useState<string | null>(null)
  const pendingIncomingWindowRef = useRef<PendingIncomingWindow | null>(null)
  const stopIncomingRingtoneRef = useRef<(() => void) | null>(null)
  const incomingCallRef = useRef<CallIncomingPayload | null>(null)
  const recoveryRef = useRef<IncomingCallRecovery | null>(null)
  const isReloadingRef = useRef(false)

  const stopRingtone = useCallback(() => {
    if (stopIncomingRingtoneRef.current) {
      stopIncomingRingtoneRef.current()
      stopIncomingRingtoneRef.current = null
    }
  }, [])

  const finishOpening = useCallback((closePopup: boolean) => {
    const pending = pendingIncomingWindowRef.current
    if (!pending) return
    pendingIncomingWindowRef.current = null
    window.clearInterval(pending.closedCheck)
    if (closePopup && !pending.popup.closed) pending.popup.close()
    setOpeningCallId(null)
  }, [])

  const handleOpenFailure = useCallback(() => {
    const pending = pendingIncomingWindowRef.current
    if (!pending) return
    finishOpening(true)
    if (incomingCallRef.current?.callId === pending.callId) {
      stopRingtone()
      stopIncomingRingtoneRef.current = playIncomingRingtone()
      toast.error(t('chat.callWindowLoadError'))
    }
  }, [finishOpening, stopRingtone, t])

  const dismissIncomingCall = useCallback(() => {
    finishOpening(true)
    stopRingtone()
    incomingCallRef.current = null
    setIncomingCall(null)
  }, [finishOpening, stopRingtone])

  const presentIncomingCall = useCallback(
    (call: CallIncomingPayload) => {
      if (endedCallsRef.current.has(call.callId) || incomingCallRef.current?.callId === call.callId)
        return
      finishOpening(true)
      incomingCallRef.current = call
      setIncomingCall(call)
      stopRingtone()
      stopIncomingRingtoneRef.current = playIncomingRingtone()
    },
    [finishOpening, stopRingtone],
  )

  useEffect(
    () =>
      useAuthStore.subscribe((current, previous) => {
        if (current.generation !== previous.generation) dismissIncomingCall()
      }),
    [dismissIncomingCall],
  )

  useEffect(() => () => finishOpening(true), [finishOpening])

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
          reason: CALL_REJECT_REASON.CALLEE_OFFLINE,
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

  // Recover an invitation that was emitted before this tab started listening.
  useEffect(() => {
    if (status !== 'authenticated' || !userId || window.location.pathname.includes('/call/')) return
    const socket = getChatSocket()
    const authGeneration = useAuthStore.getState().generation
    let mounted = true
    let needsRecovery = true
    let socketReadyWhileFetching = false
    const recover = async () => {
      if (!needsRecovery || recoveryRef.current) return
      const recovery: IncomingCallRecovery = {
        endedCalls: new Set(),
        receivedIncomingCall: false,
        disconnected: false,
      }
      recoveryRef.current = recovery
      try {
        const active = await queryClient.fetchQuery({
          queryKey: [...queryKeys.calls.active, authGeneration],
          queryFn: () => callApi.getActiveCall(),
          staleTime: 0,
        })
        if (
          !mounted ||
          useAuthStore.getState().generation !== authGeneration ||
          recovery.disconnected
        ) {
          return
        }
        needsRecovery = false
        if (recovery.receivedIncomingCall) return
        if (
          active &&
          (active.status === CALL_STATUS.RINGING || active.status === CALL_STATUS.INITIATED) &&
          active.id &&
          !recovery.endedCalls.has(active.id) &&
          active.relationship?.permissions.acceptCall &&
          active.callerId !== userId &&
          (!active.calleeId || active.calleeId === userId)
        ) {
          presentIncomingCall({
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
        } else if (incomingCallRef.current && !pendingIncomingWindowRef.current) {
          dismissIncomingCall()
        }
      } catch (err) {
        if (mounted && useAuthStore.getState().generation === authGeneration) {
          console.warn('Failed to restore active incoming call:', err)
        }
      } finally {
        if (recoveryRef.current === recovery) recoveryRef.current = null
        if (
          mounted &&
          useAuthStore.getState().generation === authGeneration &&
          socketReadyWhileFetching
        ) {
          socketReadyWhileFetching = false
          void recover()
        }
      }
    }

    const onReady = () => {
      if (recoveryRef.current) socketReadyWhileFetching = true
      else void recover()
    }
    const onDisconnect = () => {
      needsRecovery = true
      socketReadyWhileFetching = false
      if (recoveryRef.current) recoveryRef.current.disconnected = true
    }
    socket.on(REALTIME_EVENTS.READY, onReady)
    socket.on(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, onDisconnect)
    void recover()
    return () => {
      mounted = false
      recoveryRef.current = null
      socket.off(REALTIME_EVENTS.READY, onReady)
      socket.off(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, onDisconnect)
    }
  }, [dismissIncomingCall, presentIncomingCall, queryClient, status, userId])

  // Lắng nghe các tín hiệu cuộc gọi đến trên Socket.IO
  useEffect(() => {
    if (status !== 'authenticated') return
    // Cửa sổ đàm thoại riêng biệt (/call/...) không nhận modal cuộc gọi đến
    if (typeof window !== 'undefined' && window.location.pathname.includes('/call/')) return
    const socket = getChatSocket()
    let disconnectedAt: number | undefined

    const onHistoryUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.calls.history })
    }

    const onTimelineUpdated = (event: { conversationId: string }) => {
      if (isGroupCall(event)) return
      // The backend emits CALL_HISTORY_UPDATED separately when history changes.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.chat.messages(event.conversationId),
      })
    }

    const onDisconnect = () => {
      disconnectedAt ??= Date.now()
    }
    const onConnect = () => {
      // The open conversation reconciles via its cursor after socket ready.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.chat.messagesRoot,
        type: 'inactive',
        refetchType: 'none',
      })
      const since = disconnectedAt
      if (since === undefined) return
      disconnectedAt = undefined
      void queryClient.invalidateQueries(
        {
          queryKey: queryKeys.calls.history,
          predicate: ({ state }) => state.isInvalidated || state.dataUpdatedAt <= since,
        },
        { cancelRefetch: false },
      )
    }

    const onIncoming = (payload: CallIncomingPayload) => {
      if (isGroupCall(payload) || endedCallsRef.current.has(payload.callId)) return
      const generation = useAuthStore.getState().generation
      void callApi
        .getCallById(payload.callId)
        .then((call) => {
          if (
            generation !== useAuthStore.getState().generation ||
            endedCallsRef.current.has(payload.callId)
          )
            return
          if (call.status !== CALL_STATUS.RINGING && call.status !== CALL_STATUS.INITIATED) return
          if (!call.relationship?.permissions.acceptCall) return
          if (recoveryRef.current) recoveryRef.current.receivedIncomingCall = true
          presentIncomingCall(payload)
        })
        .catch(() => {
          // Fail open on an inconclusive fetch: a transient API error must not swallow the
          // ring. Accept is re-verified by the backend and block teardown cancels the modal.
          if (
            generation !== useAuthStore.getState().generation ||
            endedCallsRef.current.has(payload.callId)
          )
            return
          if (recoveryRef.current) recoveryRef.current.receivedIncomingCall = true
          presentIncomingCall(payload)
        })
    }
    const onCancelled = (payload: CallCancelledPayload) => {
      rememberTerminalCall(endedCallsRef.current, payload.callId)
      recoveryRef.current?.endedCalls.add(payload.callId)
      // Chỉ tắt modal cuộc gọi đến nếu event này thuộc về đúng cuộc gọi đang rung
      if (incomingCallRef.current && payload.callId !== incomingCallRef.current.callId) {
        return
      }
      dismissIncomingCall()
      toast.info(t('chat.callEndedCancelled'))
    }

    const onMissed = (payload: CallMissedPayload) => {
      rememberTerminalCall(endedCallsRef.current, payload.callId)
      recoveryRef.current?.endedCalls.add(payload.callId)
      if (incomingCallRef.current && payload.callId !== incomingCallRef.current.callId) {
        return
      }
      dismissIncomingCall()
      toast.info(t('chat.missedCallNotice', { reason: payload.reason }))
    }

    const onEnded = (payload: CallEndedPayload) => {
      rememberTerminalCall(endedCallsRef.current, payload.callId)
      if (isGroupCall(payload)) return
      recoveryRef.current?.endedCalls.add(payload.callId)
      if (incomingCallRef.current && payload.callId !== incomingCallRef.current.callId) {
        return
      }
      dismissIncomingCall()
    }

    socket.on(REALTIME_EVENTS.CALL_INCOMING, onIncoming)
    socket.on(REALTIME_EVENTS.CALL_HISTORY_UPDATED, onHistoryUpdated)
    socket.on(REALTIME_EVENTS.CALL_TIMELINE_UPDATED, onTimelineUpdated)
    socket.on(SOCKET_LIFECYCLE_EVENTS.CONNECT, onConnect)
    socket.on(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, onDisconnect)
    socket.on(REALTIME_EVENTS.CALL_CANCELLED, onCancelled)
    socket.on(REALTIME_EVENTS.CALL_MISSED, onMissed)
    socket.on(REALTIME_EVENTS.CALL_ENDED, onEnded)

    return () => {
      socket.off(REALTIME_EVENTS.CALL_INCOMING, onIncoming)
      socket.off(REALTIME_EVENTS.CALL_HISTORY_UPDATED, onHistoryUpdated)
      socket.off(REALTIME_EVENTS.CALL_TIMELINE_UPDATED, onTimelineUpdated)
      socket.off(SOCKET_LIFECYCLE_EVENTS.CONNECT, onConnect)
      socket.off(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, onDisconnect)
      socket.off(REALTIME_EVENTS.CALL_CANCELLED, onCancelled)
      socket.off(REALTIME_EVENTS.CALL_MISSED, onMissed)
      socket.off(REALTIME_EVENTS.CALL_ENDED, onEnded)
      stopRingtone()
    }
  }, [dismissIncomingCall, presentIncomingCall, queryClient, status, stopRingtone, t])

  // Lắng nghe tín hiệu giải phóng cuộc gọi từ popup window qua postMessage
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const type = event.data?.type
      if (type === CALL_WINDOW_READY || type === CALL_WINDOW_LOAD_FAILED) {
        const pending = pendingIncomingWindowRef.current
        if (
          !pending ||
          event.origin !== window.location.origin ||
          event.source !== pending.popup ||
          event.data.callId !== pending.callId
        ) {
          return
        }
        if (type === CALL_WINDOW_LOAD_FAILED) handleOpenFailure()
        else {
          finishOpening(false)
          dismissIncomingCall()
        }
      } else if (type === 'LEMON_CALL_TERMINATE' && event.data.callId) {
        if (event.origin !== window.location.origin || event.source !== getCallPopup()) return
        const { callId, action, reason } = event.data
        if (action === 'cancel') {
          void callApi.cancelCall(callId)
        } else if (action === 'end') {
          void callApi.endCall(callId, reason || CALL_END_REQUEST_REASON.WINDOW_CLOSED)
        }
      }
    }

    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [dismissIncomingCall, finishOpening, handleOpenFailure])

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
                  (active.status === CALL_STATUS.RINGING ||
                    active.status === CALL_STATUS.INITIATED) &&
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
      if (!incomingCall || pendingIncomingWindowRef.current) return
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

      // Keep the invitation until the popup confirms that its call screen mounted.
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

      if (!win) return

      const closedCheck = window.setInterval(() => {
        if (win.closed) handleOpenFailure()
      }, 500)
      pendingIncomingWindowRef.current = { callId: cId, popup: win, closedCheck }
      setOpeningCallId(cId)
      stopRingtone()
    },
    [handleOpenFailure, incomingCall, stopRingtone, t],
  )

  const rejectIncomingCall = useCallback(
    async (reason: string = CALL_REJECT_REASON.USER_DECLINED) => {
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
        isOpeningIncomingCall: openingCallId === incomingCall?.callId,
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
