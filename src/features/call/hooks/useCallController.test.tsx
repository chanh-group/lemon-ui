// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { GROUP_CALL } from '../constants'
import { useCallController } from './useCallController'

type LockCallback = (lock: { name: string } | null) => Promise<void> | void
interface LockJob {
  name: string
  callback: LockCallback
  signal?: AbortSignal
  abort: () => void
  resolve: () => void
  reject: (error: Error) => void
}
/** Simulates the browser boundary: queued, abortable requests and asynchronous release. */
function createLockManager() {
  const held = new Set<string>()
  const queue: LockJob[] = []
  const grant = (job: LockJob) => {
    held.add(job.name)
    job.signal?.removeEventListener('abort', job.abort)
    void Promise.resolve()
      .then(() => job.callback({ name: job.name }))
      .then(job.resolve, job.reject)
      .finally(() => {
        held.delete(job.name)
        const index = queue.findIndex((next) => next.name === job.name)
        if (index !== -1) grant(queue.splice(index, 1)[0])
      })
  }
  const request = vi.fn(
    (
      name: string,
      options: { signal?: AbortSignal; ifAvailable?: boolean },
      callback: LockCallback,
    ) =>
      new Promise<void>((resolve, reject) => {
        if (options.signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'))
          return
        }
        if (held.has(name) && options.ifAvailable) {
          void Promise.resolve(callback(null)).then(resolve, reject)
          return
        }
        const job: LockJob = {
          name,
          callback,
          signal: options.signal,
          resolve,
          reject,
          abort: () => {
            const index = queue.indexOf(job)
            if (index !== -1) queue.splice(index, 1)
            reject(new DOMException('Aborted', 'AbortError'))
          },
        }
        if (held.has(name)) {
          queue.push(job)
          options.signal?.addEventListener('abort', job.abort, { once: true })
        } else grant(job)
      }),
  )
  return { request }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
describe('one call controller across direct and group windows', () => {
  it('does not report busy when StrictMode remounts the only call controller', async () => {
    const locks = createLockManager()
    vi.stubGlobal('navigator', { locks })
    const { result } = renderHook(() => useCallController('only-user'), { reactStrictMode: true })
    await waitFor(() => expect(result.current).toBe('owned'))
    expect(locks.request).toHaveBeenCalledTimes(1)
    expect(locks.request.mock.calls[0][1]).toHaveProperty('signal')
  })
  it('allows only one owner and releases ownership when the call document unmounts', async () => {
    vi.stubGlobal('navigator', { locks: createLockManager() })
    const first = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(first.result.current).toBe('owned'))
    const second = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(second.result.current).toBe('busy'), {
      timeout: GROUP_CALL.CONTROLLER_ACQUIRE_TIMEOUT_MS + 1_000,
    })
    await act(async () => {
      first.unmount()
      await Promise.resolve()
    })
    const refreshed = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(refreshed.result.current).toBe('owned'))
  })
  it('waits for asynchronous cleanup when a call document is immediately remounted', async () => {
    vi.stubGlobal('navigator', { locks: createLockManager() })
    const previous = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(previous.result.current).toBe('owned'))
    previous.unmount()
    const next = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(next.result.current).toBe('owned'))
  })
  it('does not make different accounts share the same lock', async () => {
    const locks = createLockManager()
    vi.stubGlobal('navigator', { locks })
    const caller = renderHook(() => useCallController('caller'))
    const callee = renderHook(() => useCallController('callee'))
    await waitFor(() => {
      expect(caller.result.current).toBe('owned')
      expect(callee.result.current).toBe('owned')
    })
    expect(locks.request.mock.calls[0][0]).not.toBe(locks.request.mock.calls[1][0])
  })
  it('cancels a pending acquisition on unmount so a closed popup cannot claim the next lock', async () => {
    vi.stubGlobal('navigator', { locks: createLockManager() })
    const first = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(first.result.current).toBe('owned'))
    const abandoned = renderHook(() => useCallController('same-user'))
    await act(async () => {
      await Promise.resolve()
    })
    abandoned.unmount()
    first.unmount()
    const next = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(next.result.current).toBe('owned'))
  })
  it('does not start a controller when the browser cannot coordinate ownership atomically', async () => {
    vi.stubGlobal('navigator', {})
    const { result } = renderHook(() => useCallController('user'))
    await waitFor(() => expect(result.current).toBe('unsupported'))
  })
})
