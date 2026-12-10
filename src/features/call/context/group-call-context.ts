import { createContext, useContext } from 'react'
import type { GroupCallState } from '../utils/groupCallState'
import type {
  CallSyncResponse,
  GroupIncomingPayload,
  GroupCallIntent,
} from '../types/group-call.types'

export interface GroupCallContextValue {
  store: GroupCallState
  revision: number
  sync: () => Promise<CallSyncResponse>
  invalidate: () => void
  syncError: unknown
  incoming: GroupIncomingPayload | null
  pending: string | null
  open: (
    conversationId: string,
    media: 'voice' | 'video',
    intent?: GroupCallIntent,
    callId?: string,
  ) => boolean
  reject: (callId: string) => Promise<void>
}
export const GroupCallContext = createContext<GroupCallContextValue | null>(null)
export function useGroupCall() {
  const value = useContext(GroupCallContext)
  if (!value) throw new Error('useGroupCall requires GroupCallProvider')
  return value
}
export function useOptionalGroupCall() {
  return useContext(GroupCallContext)
}
