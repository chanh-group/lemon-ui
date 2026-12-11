export const RELATIONSHIP_STATE = {
  BLOCKED_BY_ME: 'BLOCKED_BY_ME',
  UNAVAILABLE: 'UNAVAILABLE',
  FRIENDS: 'FRIENDS',
  OUTGOING_REQUEST: 'OUTGOING_REQUEST',
  INCOMING_REQUEST: 'INCOMING_REQUEST',
  NONE: 'NONE',
} as const
export interface RelationshipSnapshot {
  userId: string
  state: (typeof RELATIONSHIP_STATE)[keyof typeof RELATIONSHIP_STATE]
  ownBlockId?: string
  permissions: {
    sendMessage: boolean
    reactMessage: boolean
    editMessage: boolean
    emitTyping: boolean
    sendReadReceipt: boolean
    startCall: boolean
    acceptCall: boolean
    issueCallToken: boolean
    sendFriendRequest: boolean
    block: boolean
    unblock: boolean
  }
}
export interface BlockedUser {
  blockedUserId: string
  blockId: string
  blockedAt: string
  user: { id: string; fullName: string; username: string; avatarUrl: string | null } | null
}

export function canBlock(relationship?: RelationshipSnapshot | null): boolean {
  return Boolean(relationship?.permissions.block)
}
