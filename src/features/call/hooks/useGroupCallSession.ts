import type { CallMedia } from '@/features/call/types/call.types'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { REALTIME_EVENTS, SOCKET_LIFECYCLE_EVENTS } from '@/domain/realtime/constants'
import { getChatSocket, isChatSocketReady } from '@/lib/socket'
import { GROUP_CALL } from '../constants'
import { useGroupCall } from '../context/group-call-context'
import { GroupCallSession } from '../utils/GroupCallSession'
import { announceGroupSession } from '../utils/groupSession'
import { keepaliveGroupLeave } from '../api/group-call.api'
import { useLiveKitGroupCall } from './useLiveKitGroupCall'
import type { GroupCallIntent, GroupMediaState } from '../types/group-call.types'

export function useGroupCallSession(
  userId: string,
  conversationId: string,
  intent: GroupCallIntent,
  callId: string | undefined,
  media: CallMedia,
) {
  const { store, sync, invalidate, revision } = useGroupCall()
  const sessionRef = useRef<GroupCallSession | null>(null)
  const cleanupTimers = useRef(new Map<GroupCallSession, ReturnType<typeof setTimeout>>())
  const onMediaState = useCallback(
    (state: GroupMediaState) => sessionRef.current?.sdkState(state),
    [],
  )
  const livekit = useLiveKitGroupCall(onMediaState)
  const session = useMemo(
    () =>
      new GroupCallSession(userId, conversationId, intent, callId, media, {
        store,
        sync,
        invalidate,
        connect: livekit.connect,
        disconnect: livekit.disconnect,
      }),
    [
      userId,
      conversationId,
      intent,
      callId,
      media,
      store,
      sync,
      invalidate,
      livekit.connect,
      livekit.disconnect,
    ],
  )
  useSyncExternalStore(session.subscribe, session.getRevision)
  const mediaReady = session.mediaReady
  const activateMedia = livekit.activateMedia
  useEffect(() => {
    if (mediaReady) activateMedia()
  }, [mediaReady, activateMedia])
  const [socketReady, setSocketReady] = useState(isChatSocketReady)
  useEffect(() => {
    const timers = cleanupTimers.current
    const pendingCleanup = timers.get(session)
    if (pendingCleanup) {
      clearTimeout(pendingCleanup)
      timers.delete(session)
    }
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
    const disconnected = () => {
      setSocketReady(false)
      session.socketDisconnected()
    }
    let reloading = false
    let unloaded = false
    let pageLeaving = false
    const onReload = (event: KeyboardEvent) => {
      if (
        event.key === 'F5' ||
        ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r')
      )
        reloading = true
    }
    const onUnload = () => {
      pageLeaving = true
      if (reloading || unloaded || session.terminal || session.left) return
      unloaded = true
      const { callId, joinAttemptId } = session.metadata
      // When all browser windows close there is no surviving opener to clean up.
      // Send the precise attempt from this popup, matching direct unload behavior.
      if (callId && joinAttemptId) keepaliveGroupLeave(callId, joinAttemptId)
    }
    const opener = window.opener
    const checkParent = setInterval(() => {
      if (opener?.closed && !session.metadata.leaveRequested) void session.leave('WINDOW_CLOSED')
      else if (opener && !session.terminal) announceGroupSession(session.metadata)
    }, GROUP_CALL.WINDOW_CHECK_MS)
    socket.on(REALTIME_EVENTS.READY, ready)
    socket.on(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, disconnected)
    window.addEventListener('keydown', onReload)
    window.addEventListener('beforeunload', onUnload)
    window.addEventListener('pagehide', onUnload)
    return () => {
      clearTimeout(boot)
      clearInterval(checkParent)
      socket.off(REALTIME_EVENTS.READY, ready)
      socket.off(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, disconnected)
      window.removeEventListener('keydown', onReload)
      window.removeEventListener('beforeunload', onUnload)
      window.removeEventListener('pagehide', onUnload)
      session.dispose()
      sessionRef.current = null
      const timer = setTimeout(() => {
        if (timers.get(session) === timer) timers.delete(session)
        if (!reloading && !pageLeaving && !session.terminal && !session.left) {
          void session.leave()
          if (sessionRef.current && sessionRef.current !== session) sessionRef.current.save()
        }
      }, 0)
      timers.set(session, timer)
    }
  }, [session])
  return { session, livekit, call: session.call, socketReady, revision }
}
