import { useEffect, useState } from 'react'
import { GROUP_CALL } from '../constants'

/** Shared direct/group media gate across tabs. The server arbitrates across devices. */
export function useCallController(userId: string) {
  const [state, setState] = useState<'pending' | 'owned' | 'busy' | 'unsupported'>('pending')
  useEffect(() => {
    if (!userId) return
    let alive = true
    let release: (() => void) | undefined
    const key = `${GROUP_CALL.CONTROLLER_KEY}:${userId}`
    const acquisition = new AbortController()
    const timeout = setTimeout(() => acquisition.abort(), GROUP_CALL.CONTROLLER_ACQUIRE_TIMEOUT_MS)
    if (navigator.locks) {
      // StrictMode cleans up its first effect before this microtask, so that probe
      // never requests a lock. Queue the real acquisition to allow an old document's
      // asynchronous release to finish; a genuinely occupied lock times out below.
      queueMicrotask(() => {
        if (!alive) return
        void navigator.locks
          .request(key, { signal: acquisition.signal }, async () => {
            clearTimeout(timeout)
            if (!alive) return
            await new Promise<void>((resolve) => {
              release = resolve
              setState('owned')
            })
          })
          .catch(() => {
            if (alive) setState('busy')
          })
      })
    } else {
      clearTimeout(timeout)
      // No non-atomic localStorage lease: a suspended tab must never lose ownership silently.
      queueMicrotask(() => {
        if (alive) setState('unsupported')
      })
    }
    return () => {
      alive = false
      clearTimeout(timeout)
      acquisition.abort()
      release?.()
    }
  }, [userId])
  return state
}
