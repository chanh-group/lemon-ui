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
    if (navigator.locks) {
      void navigator.locks
        .request(key, { ifAvailable: true }, async (lock) => {
          if (!alive) return
          if (!lock) {
            setState('busy')
            return
          }
          await new Promise<void>((resolve) => {
            release = resolve
            setState('owned')
          })
        })
        .catch(() => {
          if (alive) setState('busy')
        })
    } else {
      // No non-atomic localStorage lease: a suspended tab must never lose ownership silently.
      queueMicrotask(() => {
        if (alive) setState('unsupported')
      })
    }
    return () => {
      alive = false
      release?.()
    }
  }, [userId])
  return state
}
