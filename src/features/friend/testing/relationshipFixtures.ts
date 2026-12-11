import type { RelationshipSnapshot } from '../types/relationship.types'

export const friendRelationshipFixture: RelationshipSnapshot = {
  userId: 'peer',
  state: 'FRIENDS',
  permissions: {
    sendMessage: true,
    reactMessage: true,
    editMessage: true,
    emitTyping: true,
    sendReadReceipt: true,
    startCall: true,
    acceptCall: true,
    issueCallToken: true,
    sendFriendRequest: false,
    block: true,
    unblock: false,
  },
}
export const unavailableRelationshipFixture: RelationshipSnapshot = {
  userId: 'peer',
  state: 'UNAVAILABLE',
  permissions: {
    sendMessage: false,
    reactMessage: false,
    editMessage: false,
    emitTyping: false,
    sendReadReceipt: false,
    startCall: false,
    acceptCall: false,
    issueCallToken: false,
    sendFriendRequest: false,
    block: true,
    unblock: false,
  },
}
