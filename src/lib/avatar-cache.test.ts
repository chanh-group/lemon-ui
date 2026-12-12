import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acquireAvatar, clearAvatarCache } from './avatar-cache'
import {
  AVATAR_CACHE_IDLE_TTL_MS,
  AVATAR_CACHE_MAX_ENTRIES,
  AVATAR_CACHE_MAX_IDLE_BYTES,
} from '@/config/constants'

const blob = new Blob(['avatar'], { type: 'image/png' })
const createObjectURL = vi.fn(),
  revokeObjectURL = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  createObjectURL
    .mockReset()
    .mockImplementation(() => `blob:avatar-${createObjectURL.mock.calls.length}`)
  revokeObjectURL.mockReset()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }))
})
afterEach(() => {
  clearAvatarCache()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('avatar cache leases', () => {
  it('deduplicates in-flight requests and keeps idle public images until expiry', async () => {
    const load = vi.fn().mockResolvedValue(blob)
    const first = acquireAvatar('user', load, true),
      second = acquireAvatar('user', load, true)
    expect(load).toHaveBeenCalledTimes(1)
    expect(await first.promise).toBe(await second.promise)
    first.release()
    second.release()
    vi.advanceTimersByTime(AVATAR_CACHE_IDLE_TTL_MS - 1)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    const reuse = acquireAvatar('user', load, true)
    expect(await reuse.promise).toBe('blob:avatar-1')
    vi.advanceTimersByTime(AVATAR_CACHE_IDLE_TTL_MS)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    reuse.release()
    vi.advanceTimersByTime(AVATAR_CACHE_IDLE_TTL_MS)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:avatar-1')
  })
  it('never lets stale or duplicate cleanup release a newer entry', async () => {
    const load = vi.fn().mockResolvedValue(blob)
    const old = acquireAvatar('group', load)
    await old.promise
    clearAvatarCache()
    revokeObjectURL.mockClear()
    const next = acquireAvatar('group', load)
    await next.promise
    old.release()
    old.release()
    expect(revokeObjectURL).not.toHaveBeenCalled()
    next.release()
    next.release()
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:avatar-2')
  })
  it('aborts requests only after the last subscriber leaves and discards their late result', async () => {
    let resolve!: (blob: Blob) => void
    let signal!: AbortSignal
    const load = vi.fn((value: AbortSignal) => {
      signal = value
      return new Promise<Blob>((done) => {
        resolve = done
      })
    })
    const first = acquireAvatar('user', load, true),
      second = acquireAvatar('user', load, true)
    first.release()
    expect(signal.aborted).toBe(false)
    second.release()
    expect(signal.aborted).toBe(true)
    resolve(blob)
    expect(await first.promise).toBeNull()
    expect(createObjectURL).not.toHaveBeenCalled()
  })
  it('evicts least recently used idle entries without revoking mounted avatars', async () => {
    const load = vi.fn().mockResolvedValue(blob)
    const mounted = acquireAvatar('mounted', load, true)
    await mounted.promise
    for (let i = 0; i < AVATAR_CACHE_MAX_ENTRIES; i++) {
      const lease = acquireAvatar(`idle-${i}`, load, true)
      await lease.promise
      lease.release()
    }
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:avatar-2')
    expect(revokeObjectURL).not.toHaveBeenCalledWith('blob:avatar-1')
    mounted.release()
  })
  it('bounds retained bytes even when a single idle image exceeds the budget', async () => {
    const lease = acquireAvatar(
      'large',
      async () => new Blob([new Uint8Array(AVATAR_CACHE_MAX_IDLE_BYTES + 1)]),
      true,
    )
    await lease.promise
    lease.release()
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:avatar-1')
  })
  it('can invalidate private authorization without discarding public personal images', async () => {
    const load = vi.fn().mockResolvedValue(blob)
    const user = acquireAvatar('user', load, true),
      group = acquireAvatar('group', load)
    await Promise.all([user.promise, group.promise])
    clearAvatarCache(true)
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:avatar-2')
    expect(await acquireAvatar('user', load, true).promise).toBe('blob:avatar-1')
    expect(load).toHaveBeenCalledTimes(2)
  })
  it('does not cache empty or failed images and permits a subsequent retry', async () => {
    const failed = acquireAvatar(
      'image',
      async () => {
        throw new Error('Unavailable')
      },
      true,
    )
    expect(await failed.promise).toBeNull()
    const empty = acquireAvatar('image', async () => new Blob(), true)
    expect(await empty.promise).toBeNull()
    const retry = acquireAvatar('image', async () => blob, true)
    expect(await retry.promise).toBe('blob:avatar-1')
    expect(createObjectURL).toHaveBeenCalledTimes(1)
  })
})
