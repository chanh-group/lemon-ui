// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '@/infrastructure/api/client'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { clearAvatarCache } from './avatar-cache'
import { useAvatarSrc } from './avatar-loader'
vi.mock('@/infrastructure/api/client', () => ({ api: { get: vi.fn() } }))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}
const groupA = 'https://api.example.com/api/files/group-avatars/group-a/a.png'
const groupB = 'https://api.example.com/api/files/group-avatars/group-b/b.png'
const userA = 'https://api.example.com/api/files/avatars/user-a/a.png'
const userB = 'https://api.example.com/api/files/avatars/user-a/b.png'
const blobResponse = { data: new Blob(['image'], { type: 'image/png' }) }

describe('shared avatar loader', () => {
  const createObjectURL = vi.fn(),
    revokeObjectURL = vi.fn()
  beforeEach(() => {
    clearAvatarCache()
    vi.mocked(api.get).mockReset()
    createObjectURL
      .mockReset()
      .mockImplementation(() => `blob:avatar-${createObjectURL.mock.calls.length}`)
    revokeObjectURL.mockReset()
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL })
    useAuthStore.getState().setAccessToken('token-a')
  })
  afterEach(() => {
    cleanup()
    useAuthStore.getState().reset()
    vi.unstubAllGlobals()
  })

  it('shares a personal image between mounted screens and across route unmounts', async () => {
    vi.mocked(api.get).mockResolvedValue(blobResponse as Awaited<ReturnType<typeof api.get>>)
    const first = renderHook(() => useAvatarSrc(userA))
    const second = renderHook(() => useAvatarSrc(userA))
    await waitFor(() => expect(first.result.current).toBe('blob:avatar-1'))
    await waitFor(() => expect(second.result.current).toBe(first.result.current))
    expect(api.get).toHaveBeenCalledExactlyOnceWith(
      '/files/avatars/user-a/a.png',
      expect.objectContaining({
        responseType: 'blob',
        withCredentials: false,
        headers: { 'Content-Type': undefined },
      }),
    )
    first.unmount()
    second.unmount()
    expect(revokeObjectURL).not.toHaveBeenCalled()
    const nextScreen = renderHook(() => useAvatarSrc(userA))
    await waitFor(() => expect(nextScreen.result.current).toBe('blob:avatar-1'))
    expect(api.get).toHaveBeenCalledTimes(1)
  })
  it('loads a private group image through its authorized endpoint without forwarding cookies', async () => {
    vi.mocked(api.get).mockResolvedValue(blobResponse as Awaited<ReturnType<typeof api.get>>)
    const hook = renderHook(() => useAvatarSrc(groupA))
    await waitFor(() => expect(hook.result.current).toBe('blob:avatar-1'))
    expect(api.get).toHaveBeenCalledExactlyOnceWith(
      '/files/group-avatars/group-a/a.png',
      expect.objectContaining({
        responseType: 'blob',
        withCredentials: false,
        headers: { 'Content-Type': undefined },
      }),
    )
    hook.unmount()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:avatar-1')
    const next = renderHook(() => useAvatarSrc(groupA))
    await waitFor(() => expect(next.result.current).toBe('blob:avatar-2'))
    expect(api.get).toHaveBeenCalledTimes(2)
  })
  it.each([
    [userA, userB],
    [groupA, groupB],
  ])('hides the old photo immediately when %s changes', async (first, next) => {
    const pending = deferred<typeof blobResponse>()
    vi.mocked(api.get)
      .mockResolvedValueOnce(blobResponse as Awaited<ReturnType<typeof api.get>>)
      .mockReturnValueOnce(pending.promise as ReturnType<typeof api.get>)
    const hook = renderHook(({ src }) => useAvatarSrc(src), { initialProps: { src: first } })
    await waitFor(() => expect(hook.result.current).toBe('blob:avatar-1'))
    hook.rerender({ src: next })
    expect(hook.result.current).toBeNull()
    await act(async () => {
      pending.resolve(blobResponse)
      await pending.promise
    })
    await waitFor(() => expect(hook.result.current).toBe('blob:avatar-2'))
  })
  it('keeps public avatar cache on a token refresh but clears it on an account change', async () => {
    vi.mocked(api.get).mockResolvedValue(blobResponse as Awaited<ReturnType<typeof api.get>>)
    const hook = renderHook(() => useAvatarSrc(userA))
    await waitFor(() => expect(hook.result.current).toBe('blob:avatar-1'))
    act(() =>
      useAuthStore
        .getState()
        .refreshAccessToken('token-refreshed', useAuthStore.getState().generation),
    )
    expect(hook.result.current).toBe('blob:avatar-1')
    expect(api.get).toHaveBeenCalledTimes(1)
    act(() => useAuthStore.getState().setAccessToken('account-b'))
    expect(hook.result.current).toBeNull()
    await waitFor(() => expect(hook.result.current).toBe('blob:avatar-2'))
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:avatar-1')
  })
  it('rechecks group authorization after a token refresh', async () => {
    vi.mocked(api.get).mockResolvedValue(blobResponse as Awaited<ReturnType<typeof api.get>>)
    const hook = renderHook(() => useAvatarSrc(groupA))
    await waitFor(() => expect(hook.result.current).toBe('blob:avatar-1'))
    act(() =>
      useAuthStore.getState().refreshAccessToken('refreshed', useAuthStore.getState().generation),
    )
    await waitFor(() => expect(hook.result.current).toBe('blob:avatar-2'))
    expect(api.get).toHaveBeenCalledTimes(2)
  })
  it('drops late responses after logout and never displays an old account blob', async () => {
    const pending = deferred<typeof blobResponse>()
    vi.mocked(api.get).mockReturnValueOnce(pending.promise as ReturnType<typeof api.get>)
    const hook = renderHook(() => useAvatarSrc(userA))
    act(() => useAuthStore.getState().reset())
    await act(async () => {
      pending.resolve(blobResponse)
      await pending.promise
    })
    expect(hook.result.current).toBeNull()
    expect(createObjectURL).not.toHaveBeenCalled()
  })
  it('falls back to the existing public URL on failure while private images stay protected', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('Unavailable'))
    const publicImage = renderHook(() => useAvatarSrc(userA))
    const privateImage = renderHook(() => useAvatarSrc(groupA))
    await waitFor(() => expect(publicImage.result.current).toBe(userA))
    expect(privateImage.result.current).toBeNull()
  })
  it.each(['data:image/png;base64,aGVsbG8=', 'blob:preview', 'https://cdn.example.com/avatar.png'])(
    'preserves native loading for %s',
    (src) => {
      const hook = renderHook(() => useAvatarSrc(src))
      expect(hook.result.current).toBe(src)
      expect(api.get).not.toHaveBeenCalled()
    },
  )
})
