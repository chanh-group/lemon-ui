import { api } from '@/infrastructure/api/client'
import type { CursorPage } from '@/types/common'
import type { BlockedUser, RelationshipSnapshot } from '../types/relationship.types'
import { BLOCKED_USERS_PAGE_SIZE } from '@/config/constants'

export async function getBlockedUsers(
  cursor?: string,
  signal?: AbortSignal,
): Promise<CursorPage<BlockedUser>> {
  return (
    await api.get<CursorPage<BlockedUser>>('/friends/blocked', {
      params: { cursor, limit: BLOCKED_USERS_PAGE_SIZE },
      signal,
    })
  ).data
}
export async function getRelationship(
  userId: string,
  signal?: AbortSignal,
): Promise<RelationshipSnapshot> {
  return (await api.get<RelationshipSnapshot>(`/friends/${userId}/relationship`, { signal })).data
}
export async function unblockUser(input: {
  userId: string
  expectedBlockId: string
}): Promise<RelationshipSnapshot> {
  return (
    await api.delete<RelationshipSnapshot>(`/friends/${input.userId}/block`, {
      data: { expectedBlockId: input.expectedBlockId },
    })
  ).data
}
