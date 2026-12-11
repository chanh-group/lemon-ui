import { io, type Socket } from 'socket.io-client'
import { env } from '@/config/env'
import {
  REALTIME_EVENTS,
  SOCKET_LIFECYCLE_EVENTS,
  SUBSCRIBE_EVENTS,
} from '@/domain/realtime/constants'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import {
  ACCESS_TOKEN_REFRESH_LEAD_MS,
  SOCKET_CONNECT_TIMEOUT_MS,
} from '@/infrastructure/auth/constants'
import { tokenExpiresAt } from '@/infrastructure/auth/token'
import { maintainSocketAuth } from './socket-auth'

let socket: Socket | null = null
let pingTimer: ReturnType<typeof setInterval> | null = null
let isSocketReady = false
let stopSocketAuth: (() => void) | null = null

export type SocketConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error'

export function isChatSocketReady(): boolean {
  return Boolean(socket?.connected && isSocketReady)
}

function getSocketUrl(): string | undefined {
  return env.WS_URL.trim() || undefined
}

/**
 * Khởi tạo hoặc lấy Socket singleton instance với handshake auth token.
 */
export function getChatSocket(): Socket {
  if (!socket) {
    socket = io(getSocketUrl(), {
      auth: (callback) => callback({ token: useAuthStore.getState().accessToken }),
      transports: ['websocket', 'polling'],
      autoConnect: false,
      withCredentials: true,
      timeout: SOCKET_CONNECT_TIMEOUT_MS,
    })

    socket.on(SOCKET_LIFECYCLE_EVENTS.CONNECT, () => {
      // Start presence heartbeat 30s
      if (pingTimer) clearInterval(pingTimer)
      pingTimer = setInterval(() => {
        if (socket?.connected) {
          socket.emit(SUBSCRIBE_EVENTS.PRESENCE_PING, {})
        }
      }, 30000)
    })

    socket.on(REALTIME_EVENTS.READY, () => {
      isSocketReady = true
    })

    socket.on(SOCKET_LIFECYCLE_EVENTS.DISCONNECT, () => {
      isSocketReady = false
      if (pingTimer) {
        clearInterval(pingTimer)
        pingTimer = null
      }
    })

    socket.on(SOCKET_LIFECYCLE_EVENTS.CONNECT_ERROR, (err) => {
      isSocketReady = false
      // Token expired or invalid
      console.warn('[Socket] Connect error:', err.message)
    })
  }

  return socket
}

/**
 * Kết nối socket nếu chưa kết nối.
 */
export function connectChatSocket(): Socket {
  const s = getChatSocket()
  if (!stopSocketAuth) stopSocketAuth = maintainSocketAuth(s)
  else if (!s.connected && !s.active) {
    // Preserve explicit connection attempts after a server disconnect, while
    // letting the auth lifecycle finish renewal before using an expiring token.
    const { accessToken, status } = useAuthStore.getState()
    const expiresAt = tokenExpiresAt(accessToken)
    if (
      status === 'authenticated' &&
      (expiresAt === null || expiresAt > Date.now() + ACCESS_TOKEN_REFRESH_LEAD_MS)
    )
      s.connect()
  }
  return s
}

/**
 * Ngắt kết nối socket (khi logout).
 */
export function disconnectChatSocket(): void {
  isSocketReady = false
  stopSocketAuth?.()
  stopSocketAuth = null
  if (pingTimer) {
    clearInterval(pingTimer)
    pingTimer = null
  }
  if (socket) {
    socket.disconnect()
    socket = null
  }
}

/**
 * Báo trạng thái bắt đầu gõ phím
 */
export function emitTypingStart(conversationId: string): void {
  const s = getChatSocket()
  if (s.connected) {
    s.emit(SUBSCRIBE_EVENTS.TYPING_START, { conversationId })
  }
}

/**
 * Báo trạng thái dừng gõ phím
 */
export function emitTypingStop(conversationId: string): void {
  const s = getChatSocket()
  if (s.connected) {
    s.emit(SUBSCRIBE_EVENTS.TYPING_STOP, { conversationId })
  }
}
