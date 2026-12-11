import { invalidateRelationshipData } from './relationshipCache'
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query'
import { useAuth } from '@/features/auth/api'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { queryKeys } from '@/infrastructure/query/keys'
import type { ConversationResponse } from '@/features/conversation/types/conversation.types'
import type { CursorPage } from '@/types/common'
import { getBlockedUsers, getRelationship, unblockUser } from '../api/relationship.api'
import { blockUser } from '../api/friend.api'
import type { BlockedUser, RelationshipSnapshot } from '../types/relationship.types'
import { FRIEND_STALE_MS } from '@/config/constants'

export function useBlockedUsers(enabled: boolean) {
  const { userId, status } = useAuth()
  return useInfiniteQuery({
    queryKey: queryKeys.chat.blockedUsers(userId ?? ''),
    enabled: enabled && status === 'authenticated' && Boolean(userId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) => getBlockedUsers(pageParam, signal),
    getNextPageParam: (page) => (page.hasMore ? page.nextCursor : undefined),
    staleTime: FRIEND_STALE_MS,
  })
}

export function useRelationship(userId?: string) {
  const { userId: actorId, status } = useAuth()
  return useQuery({
    queryKey: queryKeys.chat.relationship(actorId ?? '', userId ?? ''),
    enabled: status === 'authenticated' && Boolean(actorId && userId),
    queryFn: ({ signal }) => getRelationship(userId!, signal),
    staleTime: FRIEND_STALE_MS,
  })
}

function useContactMutation<T>(operation: (input: T) => Promise<RelationshipSnapshot>) {
  const client = useQueryClient()
  const { userId } = useAuth()
  type Request = { input: T; generation: number; userId: string | undefined }
  const current = (request: Request) => request.generation === useAuthStore.getState().generation
  const request = (input: T): Request => ({
    input,
    generation: useAuthStore.getState().generation,
    userId,
  })
  const mutation = useMutation({
    mutationFn: async (request: Request) => {
      if (!current(request)) throw new Error('Session changed')
      return operation(request.input)
    },
    onSuccess: async (snapshot, request) => {
      if (!current(request) || !request.userId) return
      const userId = request.userId
      await Promise.all(
        [
          queryKeys.chat.relationships,
          queryKeys.chat.blockedUsersRoot,
          queryKeys.chat.conversations,
          queryKeys.chat.conversationRoot,
        ].map((queryKey) => client.cancelQueries({ queryKey })),
      )
      if (!current(request)) return
      client.setQueryData(queryKeys.chat.relationship(userId, snapshot.userId), snapshot)
      const update = (row: ConversationResponse) =>
        row.kind === 'DIRECT' && row.partner?.id === snapshot.userId
          ? { ...row, relationship: snapshot }
          : row
      client.setQueriesData<ConversationResponse[]>(
        { queryKey: queryKeys.chat.conversations },
        (old) => old?.map(update),
      )
      client.setQueriesData<ConversationResponse>(
        { queryKey: queryKeys.chat.conversationRoot },
        (old) => old && update(old),
      )
      if (!snapshot.ownBlockId)
        client.setQueryData<InfiniteData<CursorPage<BlockedUser>>>(
          queryKeys.chat.blockedUsers(userId),
          (old) =>
            old && {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                items: page.items.filter((item) => item.blockedUserId !== snapshot.userId),
              })),
            },
        )
      await invalidateRelationshipData(client)
    },
    onError: (_error, request) => {
      if (current(request)) void invalidateRelationshipData(client)
    },
  })
  type Options = Parameters<typeof mutation.mutate>[1]
  return {
    ...mutation,
    mutateAsync: (input: T) => mutation.mutateAsync(request(input)),
    mutate: (input: T, options?: Options) => {
      const submitted = request(input)
      mutation.mutate(submitted, {
        ...options,
        onSuccess: (...args) => {
          if (current(submitted)) options?.onSuccess?.(...args)
        },
        onError: (...args) => {
          if (current(submitted)) options?.onError?.(...args)
        },
        onSettled: (...args) => {
          if (current(submitted)) options?.onSettled?.(...args)
        },
      })
    },
  }
}

export function useBlockContact() {
  return useContactMutation(blockUser)
}
export function useUnblockUser() {
  return useContactMutation(unblockUser)
}
