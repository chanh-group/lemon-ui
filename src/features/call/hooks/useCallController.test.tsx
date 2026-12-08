// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { useCallController } from './useCallController'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
describe('one call controller across direct and group windows', () => {
  it('allows only one owner and releases ownership when the call document unmounts', async () => {
    let held = false
    const request = vi.fn(async (_name, _options, callback) => {
      if (held) return callback(null)
      held = true
      try {
        return await callback({ name: 'controller' })
      } finally {
        held = false
      }
    })
    vi.stubGlobal('navigator', { locks: { request } })
    const first = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(first.result.current).toBe('owned'))
    const second = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(second.result.current).toBe('busy'))
    await act(async () => {
      first.unmount()
      await Promise.resolve()
    })
    const refreshed = renderHook(() => useCallController('same-user'))
    await waitFor(() => expect(refreshed.result.current).toBe('owned'))
  })
  it('does not start a controller when the browser cannot coordinate ownership atomically', async () => {
    vi.stubGlobal('navigator', {})
    const { result } = renderHook(() => useCallController('user'))
    await waitFor(() => expect(result.current).toBe('unsupported'))
  })
})
