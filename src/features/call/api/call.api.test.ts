import { useAuthStore } from '@/infrastructure/auth/auth-store'
// @vitest-environment happy-dom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { api } from '@/infrastructure/api/client'
import { ApiError } from '@/infrastructure/api/errors'
import { callApi, isBenignCallStateError, sendBeaconCallTermination } from './call.api'

vi.mock('@/infrastructure/api/client', () => ({
  API_BASE_URL: 'http://localhost:3000/api',
  api: {
    post: vi.fn(),
    get: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('@/lib/socket', () => ({
  getChatSocket: () => ({ id: 'originating-tab' }),
}))

vi.mock('@/infrastructure/auth/auth-store', () => ({
  useAuthStore: {
    getState: vi.fn().mockReturnValue({ accessToken: 'mock-token' }),
  },
}))

describe('callApi', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('initiateCall sends POST /calls with conversationId and media', async () => {
    const mockResponse = {
      data: {
        id: 'call-123',
        conversationId: 'conv-456',
        callerId: 'user-1',
        media: 'VIDEO',
        status: 'INITIATED',
        startedAt: '2026-11-21T00:00:00Z',
        answeredAt: null,
        endedAt: null,
        durationSecs: 0,
      },
    }
    vi.mocked(api.post).mockResolvedValueOnce(mockResponse)

    const result = await callApi.initiateCall({ conversationId: 'conv-456', media: 'VIDEO' })
    expect(api.post).toHaveBeenCalledWith('/calls', { conversationId: 'conv-456', media: 'VIDEO' })
    expect(result).toEqual(mockResponse.data)
    expect(result).not.toHaveProperty('livekit')
  })

  it('acceptCall sends POST /calls/:id/accept', async () => {
    const mockResponse = {
      data: {
        id: 'call-123',
        status: 'ACCEPTED',
        answeredAt: '2026-11-21T00:01:00Z',
        livekit: {
          serverUrl: 'ws://localhost:7880',
          room: 'call-123',
          token: 'token-callee',
        },
      },
    }
    vi.mocked(api.post).mockResolvedValueOnce(mockResponse)

    const result = await callApi.acceptCall('call-123')
    expect(api.post).toHaveBeenCalledWith('/calls/call-123/accept')
    expect(result.status).toBe('ACCEPTED')
  })

  it('getCallToken sends GET /calls/:id/token', async () => {
    const mockResponse = {
      data: {
        serverUrl: 'ws://localhost:7880',
        room: 'call-123',
        token: 'refreshed-token',
      },
    }
    vi.mocked(api.get).mockResolvedValueOnce(mockResponse)

    const result = await callApi.getCallToken('call-123')
    expect(api.get).toHaveBeenCalledWith('/calls/call-123/token')
    expect(result.token).toBe('refreshed-token')
  })

  it('getActiveCall returns call or null', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({
      data: {
        call: {
          id: 'call-123',
          status: 'ACCEPTED',
        },
      },
    })

    const result = await callApi.getActiveCall()
    expect(api.get).toHaveBeenCalledWith(
      '/calls/active',
      expect.objectContaining({
        params: expect.objectContaining({ _t: expect.any(Number) }),
        headers: expect.objectContaining({ 'Cache-Control': expect.any(String) }),
      }),
    )
    expect(result?.id).toBe('call-123')
  })

  it('endCall sends POST /calls/:id/end', async () => {
    vi.mocked(api.post).mockResolvedValueOnce({
      data: { id: 'call-123', status: 'COMPLETED' },
    })

    const result = await callApi.endCall('call-123', 'USER_HANGUP')
    expect(api.post).toHaveBeenCalledWith('/calls/call-123/end', { reason: 'USER_HANGUP' })
    expect(result.status).toBe('COMPLETED')
  })

  it('identifies the initiating socket for personal call history updates', async () => {
    await callApi.deleteHistoryEntry('call-123')
    await callApi.clearHistory()

    const config = { headers: { 'x-call-history-socket-id': 'originating-tab' } }
    expect(api.delete).toHaveBeenNthCalledWith(1, '/calls/call-123/history', config)
    expect(api.delete).toHaveBeenNthCalledWith(2, '/calls/history', config)
  })

  it('sendBeaconCallTermination dispatches keepalive fetch for cancel', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)

    sendBeaconCallTermination({ callId: 'call-456', action: 'cancel' })

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/api/calls/call-456/cancel', {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer mock-token',
      },
      body: undefined,
    })
  })

  it('sendBeaconCallTermination dispatches keepalive fetch for end with reason', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)

    sendBeaconCallTermination({ callId: 'call-789', action: 'end', reason: 'WINDOW_CLOSED' })

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/api/calls/call-789/end', {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer mock-token',
      },
      body: JSON.stringify({ reason: 'WINDOW_CLOSED' }),
    })
  })

  it('sendBeaconCallTermination dispatches keepalive fetch for reject with default reason', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)

    sendBeaconCallTermination({ callId: 'call-999', action: 'reject' })

    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/api/calls/call-999/reject', {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer mock-token',
      },
      body: JSON.stringify({ reason: 'CALLEE_OFFLINE' }),
    })
  })
})

describe('keepalive failure boundaries', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it.each(['reject', 'throw'])(
    'handles fetch %s without retry or sensitive diagnostics',
    async (mode) => {
      const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
      const failure = new Error('mock-token must not be logged')
      const fetchMock =
        mode === 'reject'
          ? vi.fn().mockRejectedValue(failure)
          : vi.fn(() => {
              throw failure
            })
      vi.stubGlobal('fetch', fetchMock)
      expect(() => sendBeaconCallTermination({ callId: 'c', action: 'end' })).not.toThrow()
      await Promise.resolve()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(debug).toHaveBeenCalledExactlyOnceWith('Call termination request failed', {
        action: 'end',
      })
      expect(JSON.stringify(debug.mock.calls)).not.toContain('mock-token')
    },
  )

  it('keeps the end default and sends no authorization header when anonymous', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchMock)
    const state = useAuthStore.getState()
    vi.mocked(useAuthStore.getState).mockReturnValueOnce({ ...state, accessToken: null })
    sendBeaconCallTermination({ callId: 'c', action: 'end' })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/calls/c/end',
      expect.objectContaining({
        body: JSON.stringify({ reason: 'WINDOW_CLOSED' }),
        headers: { 'Content-Type': 'application/json' },
      }),
    )
  })
})

describe('isBenignCallStateError', () => {
  it('treats a terminal call state as benign and real failures as reportable', () => {
    expect(isBenignCallStateError(new ApiError('CALL_INVALID_STATE', 409, 'state'))).toBe(true)
    expect(isBenignCallStateError(new ApiError('CALL_NOT_FOUND', 404, 'missing'))).toBe(true)
    expect(isBenignCallStateError(new ApiError('INTERNAL', 500, 'boom'))).toBe(false)
    expect(isBenignCallStateError(new Error('offline'))).toBe(false)
  })
})
