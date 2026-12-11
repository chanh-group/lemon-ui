import type { Socket } from 'socket.io-client'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { tokenExpiresAt } from '@/infrastructure/auth/token'
import { ACCESS_TOKEN_REFRESH_LEAD_MS, SOCKET_AUTH_RETRY_MS } from '@/infrastructure/auth/constants'
import { refreshSessionAccessToken } from '@/infrastructure/api/client'
import { ApiError } from '@/infrastructure/api/errors'

/** Renew the handshake as well as the HTTP token, without touching call/media state. */
export function maintainSocketAuth(socket: Socket): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let renewing: { generation: number; promise: Promise<void> } | undefined
  let handshakeToken: string | null = null
  const authenticated = () => {
    const state = useAuthStore.getState()
    return !stopped && state.status === 'authenticated' && Boolean(state.accessToken)
  }
  const due = (token: string | null) => {
    const expiresAt = tokenExpiresAt(token)
    return expiresAt !== null && expiresAt - Date.now() <= ACCESS_TOKEN_REFRESH_LEAD_MS
  }
  const clearTimer = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const retry = () => {
    clearTimer()
    if (authenticated()) timer = setTimeout(() => void renew(), SOCKET_AUTH_RETRY_MS)
  }
  const schedule = () => {
    clearTimer()
    if (!authenticated()) return
    const expiresAt = tokenExpiresAt(useAuthStore.getState().accessToken)
    if (expiresAt !== null)
      timer = setTimeout(
        () => void renew(),
        Math.max(0, expiresAt - Date.now() - ACCESS_TOKEN_REFRESH_LEAD_MS),
      )
  }
  const reconnect = () => {
    if (!authenticated()) return
    // Disconnect also cancels a handshake/reconnect attempt using the previous token.
    socket.disconnect()
    socket.connect()
  }
  const renew = (): Promise<void> => {
    if (!authenticated()) return Promise.resolve()
    const { generation, accessToken } = useAuthStore.getState()
    if (renewing?.generation === generation) return renewing.promise
    const promise = refreshSessionAccessToken(generation)
      .then((token) => {
        if (!authenticated() || useAuthStore.getState().generation !== generation) return
        // A changed token reconnects synchronously through the store subscription.
        if (token === accessToken) reconnect()
      })
      .catch((error: unknown) => {
        if (!authenticated() || useAuthStore.getState().generation !== generation) return
        if (error instanceof ApiError && [401, 403].includes(error.status))
          useAuthStore.getState().reset()
        else retry()
      })
      .finally(() => {
        if (renewing?.promise === promise) renewing = undefined
      })
    renewing = { generation, promise }
    return promise
  }
  socket.auth = (callback) => {
    handshakeToken = useAuthStore.getState().accessToken
    callback({ token: handshakeToken })
  }
  const unsubscribe = useAuthStore.subscribe((current, previous) => {
    if (stopped) return
    if (current.status !== 'authenticated' || !current.accessToken) {
      clearTimer()
      socket.disconnect()
      return
    }
    if (
      current.accessToken !== previous.accessToken ||
      current.generation !== previous.generation
    ) {
      schedule()
      reconnect()
    }
  })
  const disconnected = (reason: string) => {
    // A server-forced disconnect does not trigger Socket.IO's automatic reconnection.
    // Only renew an expiring credential; revocation/outage disconnects must not loop.
    if (reason === 'io server disconnect' && due(handshakeToken)) void renew()
  }
  const checkExpiry = () => {
    if (authenticated() && due(useAuthStore.getState().accessToken)) void renew()
  }
  socket.on('disconnect', disconnected)
  socket.on('connect_error', checkExpiry)
  if (typeof window !== 'undefined') window.addEventListener('focus', checkExpiry)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', checkExpiry)
  schedule()
  if (authenticated()) {
    if (due(useAuthStore.getState().accessToken)) void renew()
    else socket.connect()
  }
  return () => {
    stopped = true
    clearTimer()
    unsubscribe()
    socket.off('disconnect', disconnected)
    socket.off('connect_error', checkExpiry)
    if (typeof window !== 'undefined') window.removeEventListener('focus', checkExpiry)
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', checkExpiry)
  }
}
