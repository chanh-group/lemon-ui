import { CALL_MEDIA } from '@/features/call/constants'
import { useMemo } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { queryKeys } from '@/infrastructure/query/keys'
import { useAuth } from '@/features/auth/api'
import { callApi } from '../api/call.api'
import type { CallEntry } from '../types/call.types'
import { callOutcome } from '../utils/history'
import { isGroupCall, type AnyCallResponse } from '../types/group-call.types'

export function mapCallEntry(item: AnyCallResponse, userId: string): CallEntry {
  const isOutgoing = item.callerId === userId
  if (isGroupCall(item))
    return {
      id: item.callId,
      conversationId: item.conversationId,
      peerId: item.conversationId,
      name: '',
      avatarUrl: null,
      direction: isOutgoing ? 'outgoing' : 'incoming',
      outcome: callOutcome(item, userId),
      callKind: 'GROUP',
      groupOpen: item.status !== 'COMPLETED',
      kind: item.media === CALL_MEDIA.VIDEO ? 'video' : 'voice',
      startedAt: item.startedAt,
      answeredAt: item.answeredAt,
      durationSecs: item.durationSecs,
    }
  const peer = isOutgoing ? item.callee : item.caller
  const outcome = callOutcome(item, userId)
  return {
    id: item.id,
    relationship: item.relationship,
    conversationId: item.conversationId,
    peerId: isOutgoing ? (item.calleeId ?? '') : item.callerId,
    name: peer?.fullName || peer?.username || '',
    avatarUrl: peer?.avatarUrl,
    direction: isOutgoing ? 'outgoing' : 'incoming',
    outcome,
    kind: item.media === CALL_MEDIA.VIDEO ? 'video' : 'voice',
    startedAt: item.startedAt,
    answeredAt: item.answeredAt,
    durationSecs: item.durationSecs,
  }
}

export function useCallHistory() {
  const { userId, status } = useAuth()

  const query = useInfiniteQuery({
    queryKey: [...queryKeys.calls.history, userId],
    enabled: status === 'authenticated' && Boolean(userId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => callApi.listCalls({ limit: 50, cursor: pageParam }),
    getNextPageParam: (page) => (page.hasMore ? (page.nextCursor ?? undefined) : undefined),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  })
  const calls = useMemo(() => {
    if (!userId) return []
    const seen = new Set<string>()
    return (query.data?.pages.flatMap((page) => page.items) ?? [])
      .filter((item) => {
        if (seen.has(item.id)) return false
        seen.add(item.id)
        return true
      })
      .map((item) => mapCallEntry(item, userId))
  }, [query.data, userId])
  return { ...query, calls, userId }
}
