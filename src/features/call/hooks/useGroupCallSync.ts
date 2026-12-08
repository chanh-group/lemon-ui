import { useCallback, useEffect, useRef, useState } from 'react'
import { groupCallApi } from '../api/group-call.api'
import { GROUP_CALL } from '../constants'
import { GroupCallState } from '../utils/groupCallState'
import type { CallSyncResponse } from '../types/group-call.types'

export function useGroupCallSync(store: GroupCallState) {
  const flight = useRef<Promise<CallSyncResponse> | null>(null)
  const dirty = useRef(false)
  const sequence = useRef(0)
  const mounted = useRef(true)
  const [error, setError] = useState<unknown>(null)
  const invalidate = useCallback(() => {
    sequence.current++
    dirty.current = true
  }, [])
  const sync = useCallback((): Promise<CallSyncResponse> => {
    if (flight.current) {
      dirty.current = true
      return flight.current
    }
    const run = async () => {
      let result: CallSyncResponse | undefined
      for (let read = 0; read < GROUP_CALL.SYNC_MAX_READS; read++) {
        dirty.current = false
        const request = sequence.current
        result = await groupCallApi.sync([...store.known.keys()])
        if (!mounted.current) return result
        if (request === sequence.current) store.reconcile(result)
        if (!dirty.current && request === sequence.current) {
          setError(null)
          return result
        }
      }
      // A changing state needs a fresh explicit read; never apply a superseded response.
      throw new Error('CALL_STATE_UNCONFIRMED')
    }
    const promise = run()
      .catch((err: unknown) => {
        if (mounted.current) setError(err)
        throw err
      })
      .finally(() => {
        if (flight.current === promise) flight.current = null
      })
    flight.current = promise
    return promise
  }, [store])
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return { sync, invalidate, error }
}
