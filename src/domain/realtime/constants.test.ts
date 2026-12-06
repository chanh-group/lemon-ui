import { describe, expect, it } from 'vitest'
import { REALTIME_EVENTS, SOCKET_LIFECYCLE_EVENTS, SUBSCRIBE_EVENTS } from './constants'

describe('realtime event constants', () => {
  it('maps subscribe event keys to the backend wire names', () => {
    expect(SUBSCRIBE_EVENTS).toEqual({
      CONV_JOIN: 'conv:join',
      CONV_LEAVE: 'conv:leave',
      TYPING_START: 'typing:start',
      TYPING_STOP: 'typing:stop',
      PRESENCE_PING: 'presence:ping',
    })
  })

  it('maps realtime event keys to the backend wire names and retains UI-only events', () => {
    expect(REALTIME_EVENTS).toEqual({
      READY: 'ready',
      ERROR: 'error',
      TYPING: 'typing',
      MESSAGE_CORRELATED: 'message:correlated',
      MESSAGE_NEW: 'message:new',
      MESSAGE_UPDATED: 'message:updated',
      MESSAGE_REVOKED: 'message:revoked',
      MESSAGE_HIDDEN: 'message:hidden',
      READ_UPDATED: 'read:updated',
      MESSAGE_REACTION: 'message:reaction',
      FRIEND_REQUEST_NEW: 'friend:request:new',
      FRIEND_REQUEST_CANCELLED: 'friend:request:cancelled',
      FRIEND_REQUEST_ACCEPTED: 'friend:request:accepted',
      FRIEND_REQUEST_DECLINED: 'friend:request:declined',
      FRIEND_REMOVED: 'friend:removed',
      STORY_REACTION: 'story:reaction',
      STORY_REACTION_REMOVED: 'story:reaction:removed',
      CONVERSATION_CREATED: 'conversation:created',
      CONVERSATION_UPDATED: 'conversation:updated',
      CONVERSATION_DISBANDED: 'conversation:disbanded',
      MEMBER_ADDED: 'member:added',
      MEMBER_REMOVED: 'member:removed',
      MEMBER_ROLE_CHANGED: 'member:role-changed',
      CALL_INCOMING: 'call:incoming',
      CALL_HISTORY_UPDATED: 'call:history-updated',
      CALL_TIMELINE_UPDATED: 'call:timeline-updated',
      CALL_ACCEPTED: 'call:accepted',
      CALL_REJECTED: 'call:rejected',
      CALL_CANCELLED: 'call:cancelled',
      CALL_MISSED: 'call:missed',
      CALL_ENDED: 'call:ended',
      CALL_USER_DISCONNECTED: 'call:user-disconnected',
      CALL_USER_RECONNECTED: 'call:user-reconnected',
      NOTIFICATION: 'notification',
      NOTIFICATION_NEW: 'notification:new',
    })
  })

  it('maps socket lifecycle event keys to their Socket.IO wire names', () => {
    expect(SOCKET_LIFECYCLE_EVENTS).toEqual({
      CONNECT: 'connect',
      DISCONNECT: 'disconnect',
      CONNECT_ERROR: 'connect_error',
      RECONNECT_ATTEMPT: 'reconnect_attempt',
    })
  })
})
