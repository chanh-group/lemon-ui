import { useMemo } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { queryKeys } from '@/infrastructure/query/keys'
import { useAuth } from '@/features/auth/api'
import { callApi } from '../api/call.api'
import type { CallEntry, CallResponse } from '../types/call.types'

export function mapCallEntry(item: CallResponse, userId: string): CallEntry {
  const isOutgoing = item.callerId === userId
  const peer = isOutgoing ? item.callee : item.caller
  const outcome: CallEntry['outcome'] = item.answeredAt
    ? item.endedAt
      ? 'answered'
      : 'ongoing'
    : item.status === 'MISSED'
      ? 'missed'
      : item.status === 'REJECTED'
        ? 'rejected'
        : item.status === 'FAILED'
          ? 'failed'
          : item.status === 'CANCELLED' || item.status === 'COMPLETED'
            ? isOutgoing
              ? 'cancelled'
              : 'missed'
            : 'ongoing'
  return {
    id: item.id,
    conversationId: item.conversationId,
    peerId: isOutgoing ? (item.calleeId ?? '') : item.callerId,
    name: peer?.fullName || peer?.username || '',
    avatarUrl: peer?.avatarUrl,
    direction: isOutgoing ? 'outgoing' : 'incoming',
    outcome,
    kind: item.media === 'VIDEO' ? 'video' : 'voice',
    startedAt: item.startedAt,
    answeredAt: item.answeredAt,
    durationSecs: item.durationSecs,
  }
}

export function useCallHistory() {
  const { user, status } = useAuth()
  const userId = user?.id

  const query = useInfiniteQuery({
    queryKey: [...queryKeys.calls.history, userId],
    enabled: status === 'authenticated' && Boolean(userId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => callApi.listCalls({ limit: 50, cursor: pageParam }),
    getNextPageParam: (page) => (page.hasMore ? (page.nextCursor ?? undefined) : undefined),
    staleTime: 30_000,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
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
  return { ...query, calls }
}
