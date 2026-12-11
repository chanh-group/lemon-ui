import type { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/infrastructure/query/keys'

export function invalidateRelationshipData(client: QueryClient) {
  return Promise.all(
    [
      queryKeys.chat.relationships,
      queryKeys.chat.blockedUsersRoot,
      queryKeys.chat.friends,
      queryKeys.chat.friendRequests,
      queryKeys.chat.conversations,
      queryKeys.chat.conversationRoot,
      queryKeys.chat.userSearchRoot,
      queryKeys.calls.history,
      queryKeys.calls.active,
    ].map((queryKey) => client.invalidateQueries({ queryKey })),
  )
}
