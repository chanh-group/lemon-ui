import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { REALTIME_EVENTS, SOCKET_LIFECYCLE_EVENTS } from '@/domain/realtime/constants'
import { getChatSocket, isChatSocketReady } from '@/lib/socket'
import { GROUP_CALL } from '../constants'
import { useGroupCall } from '../context/group-call-context'
import { GroupCallSession } from '../utils/GroupCallSession'
import { useLiveKitGroupCall } from './useLiveKitGroupCall'
import type { GroupCallIntent, GroupMediaState } from '../types/group-call.types'

export function useGroupCallSession(
  userId: string,
  conversationId: string,
  intent: GroupCallIntent,
  callId: string | undefined,
  media: 'VOICE' | 'VIDEO',
) {
  const { store, sync, invalidate, revision } = useGroupCall()
  const sessionRef = useRef<GroupCallSession | null>(null)
  const onMediaState = useCallback(
    (state: GroupMediaState) => sessionRef.current?.sdkState(state),
    [],
  )
  const livekit = useLiveKitGroupCall(onMediaState)
  const [session] = useState(
    () =>
      new GroupCallSession(userId, conversationId, intent, callId, media, {
        store,
        sync,
        invalidate,
        connect: livekit.connect,
        disconnect: livekit.disconnect,
      }),
  )
  useSyncExternalStore(session.subscribe, session.getRevision)
  const mediaConfirmed = session.mediaConfirmed
  const activateMedia = livekit.activateMedia
  useEffect(() => {
    if (mediaConfirmed) activateMedia()
  }, [mediaConfirmed, activateMedia])
  const [socketReady, setSocketReady] = useState(isChatSocketReady)
  useEffect(() => {
    sessionRef.current = session
    session.attach()
    session.save()
    // Deferral prevents StrictMode's mount probe from sending duplicate Start/Join.
    const boot = setTimeout(() => {
      void session.boot()
    }, 0)
    const socket = getChatSocket()
    const ready = () => {
      setSocketReady(true)
      void session.ready()
    }
    const disconnected = () => setSocketReady(false)
    const onParent = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.opener) return
      if (
        event.data?.type !== 'LEMON_GROUP_PARENT_LEAVE' ||
        event.data.conversationId !== conversationId
      )
        return
      if (event.data.callId && event.data.callId !== session.metadata.callId) return
      if (event.data.joinAttemptId && event.data.joinAttemptId !== session.metadata.joinAttemptId)
        return
      void session.leave('WINDOW_CLOSED')
    }
    const opener = window.opener
    const checkParent = setInterval(() => {
      if (opener?.closed && !session.metadata.leaveRequested) void session.leave('WINDOW_CLOSED')
    }, GROUP_CALL.WINDOW_CHECK_MS)
    socket.on(REALTIME_EVENTS.READY, ready)
    socket.on(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, disconnected)
    window.addEventListener('message', onParent)
    return () => {
      clearTimeout(boot)
      clearInterval(checkParent)
      socket.off(REALTIME_EVENTS.READY, ready)
      socket.off(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, disconnected)
      window.removeEventListener('message', onParent)
      session.dispose()
      sessionRef.current = null
    }
  }, [session, conversationId])
  return { session, livekit, call: session.call, socketReady, revision }
}
