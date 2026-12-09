// @vitest-environment happy-dom
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { api } from '@/infrastructure/api/client'
import { groupCallApi, keepaliveGroupLeave, keepaliveGroupReject } from './group-call.api'
import { groupSnapshot, ids, credentials, syncResult } from '../testing/groupFixtures'
import { callApi } from './call.api'

vi.mock('@/infrastructure/api/client', () => ({
  API_BASE_URL: '/api',
  api: { get: vi.fn(), post: vi.fn() },
}))
vi.mock('@/infrastructure/auth/auth-store', () => ({
  useAuthStore: { getState: () => ({ accessToken: 'auth' }) },
}))
beforeEach(() => vi.clearAllMocks())
describe('group REST contract alongside direct', () => {
  it('starts without credentials and strips accidental credentials from the snapshot', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { ...groupSnapshot(), livekit: credentials } })
    expect(await groupCallApi.start(ids.conversation, 'VIDEO')).not.toHaveProperty('livekit')
    expect(api.post).toHaveBeenCalledWith(
      '/calls',
      { conversationId: ids.conversation, media: 'VIDEO' },
      expect.anything(),
    )
  })
  it('accepts and joins using both stable attempt IDs, returning credentials separately', async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { ...groupSnapshot({ myState: 'ACCEPTED' }), livekit: credentials },
    })
    const body = { joinAttemptId: ids.attempt, previousJoinAttemptId: null }
    const accepted = await groupCallApi.accept(ids.call, body)
    await groupCallApi.join(ids.call, body)
    expect(api.post).toHaveBeenCalledWith(`/calls/${ids.call}/accept`, body, expect.anything())
    expect(api.post).toHaveBeenCalledWith(`/calls/${ids.call}/join`, body, expect.anything())
    expect(accepted.call).not.toHaveProperty('livekit')
    expect(accepted.livekit.token).toBe(credentials.token)
  })
  it('requests an attempt-scoped token and sends a personal leave, never a direct end reason', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: credentials })
    vi.mocked(api.post).mockResolvedValue({ data: groupSnapshot({ myState: 'LEFT' }) })
    await groupCallApi.token(ids.call, ids.attempt)
    await groupCallApi.leave(ids.call, { joinAttemptId: ids.attempt, reason: 'USER_LEAVE' })
    await groupCallApi.end(ids.call)
    expect(api.get).toHaveBeenCalledWith(
      `/calls/${ids.call}/token`,
      expect.objectContaining({ params: { joinAttemptId: ids.attempt } }),
    )
    expect(api.post).toHaveBeenCalledWith(
      `/calls/${ids.call}/leave`,
      { joinAttemptId: ids.attempt, reason: 'USER_LEAVE' },
      expect.anything(),
    )
    expect(api.post).toHaveBeenCalledWith(`/calls/${ids.call}/end`, {}, expect.anything())
  })
  it('deduplicates and bounds sync known IDs and serializes them with commas', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: syncResult() })
    const many = Array.from(
      { length: 60 },
      (_, i) => `20000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    )
    await groupCallApi.sync([...many, many[0]])
    const config = vi.mocked(api.get).mock.calls[0][1]
    expect(config?.params.knownCallIds.split(',')).toHaveLength(50)
  })
  it('leaves on window closure with keepalive and a precise attempt', () => {
    const fetch = vi.fn().mockResolvedValue({})
    vi.stubGlobal('fetch', fetch)
    keepaliveGroupLeave(ids.call, ids.attempt)
    expect(fetch).toHaveBeenCalledWith(
      `/api/calls/${ids.call}/leave`,
      expect.objectContaining({
        keepalive: true,
        body: JSON.stringify({ joinAttemptId: ids.attempt, reason: 'WINDOW_CLOSED' }),
      }),
    )
  })
  it('preserves the direct accept body and direct token URL unchanged', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: {} })
    vi.mocked(api.get).mockResolvedValue({ data: credentials })
    await callApi.acceptCall(ids.call)
    await callApi.getCallToken(ids.call)
    expect(api.post).toHaveBeenCalledWith(`/calls/${ids.call}/accept`)
    expect(api.get).toHaveBeenCalledWith(`/calls/${ids.call}/token`)
  })
  it('rejects an unanswered group invitation with CALLEE_OFFLINE on window closure', () => {
    const fetch = vi.fn().mockResolvedValue({})
    vi.stubGlobal('fetch', fetch)
    keepaliveGroupReject(ids.call)
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`/api/calls/${ids.call}/reject`, {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer auth' },
      body: JSON.stringify({ reason: 'CALLEE_OFFLINE' }),
    })
    expect(api.post).not.toHaveBeenCalled()
  })
})
