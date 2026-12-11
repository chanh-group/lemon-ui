// @vitest-environment happy-dom
import axios, {
  AxiosError,
  AxiosHeaders,
  type InternalAxiosRequestConfig,
  type AxiosResponse,
} from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/infrastructure/api/client'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { ACCESS_TOKEN_REFRESH_LEAD_MS, SOCKET_AUTH_RETRY_MS } from '@/infrastructure/auth/constants'
import { REALTIME_EVENTS } from '@/domain/realtime/constants'
import { connectChatSocket, disconnectChatSocket, getChatSocket, isChatSocketReady } from './socket'

const transport = vi.hoisted(() => {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>()
  const fire = (event: string, ...args: unknown[]) =>
    listeners.get(event)?.forEach((listener) => listener(...args))
  const socket = {
    connected: false,
    auth: (_callback: (credentials: { token: string | null }) => void) => {},
    credentials: [] as Array<{ token: string | null }>,
    connect: vi.fn(() => {
      socket.auth((credentials) => socket.credentials.push(credentials))
      return socket
    }),
    disconnect: vi.fn(() => {
      if (socket.connected) {
        socket.connected = false
        fire('disconnect', 'io client disconnect')
      }
      return socket
    }),
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
      return socket
    }),
    off: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(listener)
      return socket
    }),
    emit: vi.fn(),
  }
  return { socket, listeners, fire }
})
vi.mock('socket.io-client', () => ({
  io: vi.fn((_url, options) => {
    transport.socket.auth = options.auth
    return transport.socket
  }),
}))

function token(expiresInSeconds: number, suffix = '') {
  return `header.${btoa(JSON.stringify({ sub: 'me', exp: Date.now() / 1000 + expiresInSeconds }))}.${suffix}`
}
function refreshed(accessToken: string) {
  return { data: { success: true, data: { accessToken } } } as AxiosResponse
}
function ready() {
  transport.socket.connected = true
  transport.fire('connect')
  transport.fire(REALTIME_EVENTS.READY, { userId: 'me' })
}
function forceDisconnect() {
  transport.socket.connected = false
  transport.fire('disconnect', 'io server disconnect')
}
const adapter = api.defaults.adapter
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-12T00:00:00Z'))
  transport.listeners.clear()
  transport.socket.connected = false
  transport.socket.credentials.length = 0
  vi.clearAllMocks()
  useAuthStore.getState().setAccessToken(token(900))
})
afterEach(() => {
  disconnectChatSocket()
  useAuthStore.getState().reset()
  api.defaults.adapter = adapter
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('socket JWT renewal', () => {
  it('refreshes before expiry, replaces the handshake, and waits for backend ready', async () => {
    const post = vi
      .spyOn(axios, 'post')
      .mockImplementation(async () => refreshed(token(900, 'new')))
    connectChatSocket()
    ready()
    const generation = useAuthStore.getState().generation
    await vi.advanceTimersByTimeAsync(900_000 - ACCESS_TOKEN_REFRESH_LEAD_MS - 1)
    expect(post).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(post).toHaveBeenCalledTimes(1)
    expect(transport.socket.connect).toHaveBeenCalledTimes(2)
    expect(transport.socket.credentials.at(-1)?.token).toBe(useAuthStore.getState().accessToken)
    expect(useAuthStore.getState().generation).toBe(generation)
    expect(isChatSocketReady()).toBe(false)
    transport.socket.connected = true
    transport.fire('connect')
    expect(isChatSocketReady()).toBe(false)
    transport.fire(REALTIME_EVENTS.READY)
    expect(isChatSocketReady()).toBe(true)
  })

  it('reconnects immediately when an HTTP 401 refresh succeeds', async () => {
    const newToken = token(1800, 'new')
    const post = vi.spyOn(axios, 'post').mockResolvedValue(refreshed(newToken))
    api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      const response = {
        config,
        status: 200,
        statusText: '',
        headers: new AxiosHeaders(),
        data: { success: true, data: 'ok' },
      }
      if (config.headers.get('Authorization') !== `Bearer ${newToken}`)
        throw new AxiosError('expired', undefined, config, undefined, { ...response, status: 401 })
      return response
    }
    connectChatSocket()
    ready()
    await expect(api.get('/protected')).resolves.toMatchObject({ data: 'ok' })
    expect(post).toHaveBeenCalledTimes(1)
    expect(transport.socket.connect).toHaveBeenCalledTimes(2)
    expect(transport.socket.credentials.at(-1)?.token).toBe(newToken)
    expect(isChatSocketReady()).toBe(false)
    ready()
    expect(isChatSocketReady()).toBe(true)
  })

  it('shares proactive renewal with concurrent HTTP 401 requests', async () => {
    let resolve!: (value: AxiosResponse) => void
    const post = vi.spyOn(axios, 'post').mockReturnValue(
      new Promise((done) => {
        resolve = done
      }),
    )
    const newToken = token(1800, 'new')
    api.defaults.adapter = async (config) => {
      const response = {
        config,
        status: 200,
        statusText: '',
        headers: new AxiosHeaders(),
        data: { success: true, data: 'ok' },
      }
      if (config.headers.get('Authorization') !== `Bearer ${newToken}`)
        throw new AxiosError('expired', undefined, config, undefined, { ...response, status: 401 })
      return response
    }
    connectChatSocket()
    ready()
    await vi.advanceTimersByTimeAsync(900_000 - ACCESS_TOKEN_REFRESH_LEAD_MS)
    const requests = Promise.all([api.get('/one'), api.get('/two')])
    await vi.advanceTimersByTimeAsync(0)
    expect(post).toHaveBeenCalledTimes(1)
    resolve(refreshed(newToken))
    await requests
    expect(transport.socket.connect).toHaveBeenCalledTimes(2)
  })

  it('recovers a server expiry disconnect even if the proactive timer was throttled', async () => {
    vi.spyOn(axios, 'post').mockResolvedValue(refreshed(token(1800, 'new')))
    connectChatSocket()
    ready()
    vi.setSystemTime(Date.now() + 900_000)
    forceDisconnect()
    await vi.advanceTimersByTimeAsync(0)
    expect(transport.socket.connect).toHaveBeenCalledTimes(2)
    ready()
    expect(isChatSocketReady()).toBe(true)
  })

  it('retries temporary refresh failures while retaining the authenticated session', async () => {
    const post = vi
      .spyOn(axios, 'post')
      .mockRejectedValueOnce(new AxiosError('offline'))
      .mockResolvedValueOnce(refreshed(token(1800, 'new')))
    connectChatSocket()
    ready()
    await vi.advanceTimersByTimeAsync(900_000 - ACCESS_TOKEN_REFRESH_LEAD_MS)
    expect(useAuthStore.getState().status).toBe('authenticated')
    expect(transport.socket.disconnect).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(SOCKET_AUTH_RETRY_MS)
    expect(post).toHaveBeenCalledTimes(2)
    expect(transport.socket.connect).toHaveBeenCalledTimes(2)
  })

  it('ends authentication on a rejected refresh without reconnecting in a loop', async () => {
    const post = vi.spyOn(axios, 'post').mockRejectedValue(
      new AxiosError('revoked', undefined, undefined, undefined, {
        status: 401,
      } as AxiosResponse),
    )
    connectChatSocket()
    ready()
    await vi.advanceTimersByTimeAsync(900_000 - ACCESS_TOKEN_REFRESH_LEAD_MS)
    expect(useAuthStore.getState().status).toBe('anonymous')
    await vi.advanceTimersByTimeAsync(15_000)
    expect(post).toHaveBeenCalledTimes(1)
    expect(transport.socket.connect).toHaveBeenCalledTimes(1)
  })

  it('does not refresh or reconnect a server-revoked socket with a fresh credential', async () => {
    const post = vi.spyOn(axios, 'post')
    connectChatSocket()
    ready()
    forceDisconnect()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(post).not.toHaveBeenCalled()
    expect(transport.socket.connect).toHaveBeenCalledTimes(1)
  })

  it('preserves explicit connect attempts after a server disconnect with an unexpired token', async () => {
    const post = vi.spyOn(axios, 'post')
    connectChatSocket()
    ready()
    forceDisconnect()
    connectChatSocket()
    expect(transport.socket.connect).toHaveBeenCalledTimes(2)
    expect(post).not.toHaveBeenCalled()
  })

  it('ignores refresh completion after logout and removes renewal timers/listeners', async () => {
    let resolve!: (value: AxiosResponse) => void
    vi.spyOn(axios, 'post').mockReturnValue(
      new Promise((done) => {
        resolve = done
      }),
    )
    connectChatSocket()
    ready()
    await vi.advanceTimersByTimeAsync(900_000 - ACCESS_TOKEN_REFRESH_LEAD_MS)
    disconnectChatSocket()
    useAuthStore.getState().reset()
    resolve(refreshed(token(900, 'late')))
    await vi.advanceTimersByTimeAsync(0)
    expect(useAuthStore.getState().accessToken).toBeNull()
    expect(transport.socket.connect).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('refreshes immediately when starting with an already expired access token', async () => {
    useAuthStore.getState().setAccessToken(token(-1))
    vi.spyOn(axios, 'post').mockResolvedValue(refreshed(token(900, 'new')))
    getChatSocket()
    expect(transport.socket.connect).not.toHaveBeenCalled()
    connectChatSocket()
    expect(transport.socket.connect).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(0)
    expect(transport.socket.connect).toHaveBeenCalledTimes(1)
    expect(transport.socket.credentials.at(-1)?.token).toBe(useAuthStore.getState().accessToken)
  })
})
