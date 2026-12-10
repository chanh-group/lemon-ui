// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { groupCallApi } from '../api/group-call.api'
import { GroupCallState } from '../utils/groupCallState'
import { useGroupCallSync } from './useGroupCallSync'
import { deferred, groupSnapshot, ids, syncResult } from '../testing/groupFixtures'
import type { CallSyncResponse } from '../types/group-call.types'

vi.mock('../api/group-call.api', () => ({ groupCallApi: { sync: vi.fn() } }))
beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)
describe('bounded call synchronization', () => {
  it('shares an in-flight read without treating another reader as a state change', async () => {
    const response = deferred<CallSyncResponse>()
    vi.mocked(groupCallApi.sync).mockReturnValue(response.promise)
    const store = new GroupCallState()
    const { result } = renderHook(() => useGroupCallSync(store))
    let request!: Promise<CallSyncResponse>
    act(() => {
      request = result.current.sync()
      expect(result.current.sync()).toBe(request)
      expect(result.current.sync()).toBe(request)
    })
    await act(async () => {
      response.resolve(syncResult(groupSnapshot()))
      await request
    })
    expect(groupCallApi.sync).toHaveBeenCalledTimes(1)
    expect(store.calls.get(ids.call)?.myState).toBe('INVITED')
  })
  it('coalesces concurrent reads and ignores a snapshot superseded by a terminal event', async () => {
    const first = deferred<CallSyncResponse>()
    vi.mocked(groupCallApi.sync)
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(syncResult(groupSnapshot({ status: 'COMPLETED' })))
    const store = new GroupCallState()
    const { result } = renderHook(() => useGroupCallSync(store))
    let promise!: Promise<CallSyncResponse>
    act(() => {
      promise = result.current.sync()
      expect(result.current.sync()).toBe(promise)
      result.current.invalidate()
      store.end({ kind: 'GROUP', callId: ids.call, conversationId: ids.conversation })
    })
    await act(async () => {
      first.resolve(syncResult(groupSnapshot()))
      await promise
    })
    expect(groupCallApi.sync).toHaveBeenCalledTimes(2)
    expect(store.calls.get(ids.call)?.status).toBe('COMPLETED')
  })
  it('does not write an HTTP result into an unmounted user session', async () => {
    const response = deferred<CallSyncResponse>()
    vi.mocked(groupCallApi.sync).mockReturnValue(response.promise)
    const store = new GroupCallState()
    const { result, unmount } = renderHook(() => useGroupCallSync(store))
    let promise!: Promise<CallSyncResponse>
    act(() => {
      promise = result.current.sync()
    })
    unmount()
    response.resolve(syncResult(groupSnapshot()))
    await promise
    expect(store.calls.size).toBe(0)
  })
})
