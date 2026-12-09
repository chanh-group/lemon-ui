import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { REALTIME_EVENTS } from '@/domain/realtime/constants'
import { getChatSocket, isChatSocketReady } from '@/lib/socket'
import { queryKeys } from '@/infrastructure/query/keys'
import { GROUP_CALL } from '../constants'
import {
  groupEventSchema,
  groupIncomingSchema,
  groupCallSummarySchema,
  type GroupIncomingPayload,
  type GroupParticipantState,
} from '../types/group-call.types'
import type { GroupCallState } from '../utils/groupCallState'

const events = [
  REALTIME_EVENTS.CALL_INCOMING,
  REALTIME_EVENTS.CALL_PARTICIPANT_ACCEPTED,
  REALTIME_EVENTS.CALL_PARTICIPANT_DECLINED,
  REALTIME_EVENTS.CALL_PARTICIPANT_MISSED,
  REALTIME_EVENTS.CALL_PARTICIPANT_JOINED,
  REALTIME_EVENTS.CALL_PARTICIPANT_RECONNECTING,
  REALTIME_EVENTS.CALL_PARTICIPANT_RECONNECTED,
  REALTIME_EVENTS.CALL_PARTICIPANT_LEFT,
  REALTIME_EVENTS.CALL_HOST_TRANSFERRED,
  REALTIME_EVENTS.CALL_UPDATED,
  REALTIME_EVENTS.CALL_ENDED,
  REALTIME_EVENTS.CALL_HISTORY_UPDATED,
  REALTIME_EVENTS.CALL_TIMELINE_UPDATED,
] as const

const participantStates: Partial<Record<(typeof events)[number], GroupParticipantState>> = {
  [REALTIME_EVENTS.CALL_PARTICIPANT_ACCEPTED]: 'ACCEPTED',
  [REALTIME_EVENTS.CALL_PARTICIPANT_DECLINED]: 'DECLINED',
  [REALTIME_EVENTS.CALL_PARTICIPANT_MISSED]: 'MISSED',
  [REALTIME_EVENTS.CALL_PARTICIPANT_JOINED]: 'JOINED',
  [REALTIME_EVENTS.CALL_PARTICIPANT_RECONNECTING]: 'RECONNECTING',
  [REALTIME_EVENTS.CALL_PARTICIPANT_RECONNECTED]: 'JOINED',
  [REALTIME_EVENTS.CALL_PARTICIPANT_LEFT]: 'LEFT',
}

export function useGroupCallRealtime(options: {
  store: GroupCallState
  userId: string
  sync: () => Promise<unknown>
  invalidate: () => void
  onIncoming: (incoming: GroupIncomingPayload) => void
  onDismiss: (callId: string) => void
  onTimeline: (conversationId: string, messageId: string) => void
}) {
  const { store, userId, sync, invalidate, onIncoming, onDismiss, onTimeline } = options
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!userId) return
    const socket = getChatSocket()
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        void sync().catch(() => undefined)
      }, GROUP_CALL.SYNC_COALESCE_MS)
    }
    const listeners = events.map((name) => {
      const handler = (raw: unknown) => {
        const parsed = groupEventSchema.safeParse(raw)
        if (!parsed.success) return
        const event = parsed.data
        invalidate()
        store.track(event.callId)
        let handled = false
        if (name === REALTIME_EVENTS.CALL_INCOMING) {
          const incoming = groupIncomingSchema.safeParse(raw)
          if (incoming.success && incoming.data.caller.id !== userId) onIncoming(incoming.data)
        }
        if (name === REALTIME_EVENTS.CALL_ENDED) {
          store.end(event)
          onDismiss(event.callId)
          handled = true
        }
        const participantState = participantStates[name]
        if (participantState) handled = store.participant(event, participantState, userId)
        if (name === REALTIME_EVENTS.CALL_UPDATED) {
          const summary = groupCallSummarySchema.safeParse(raw)
          if (summary.success) handled = store.update(summary.data)
        }
        if (name === REALTIME_EVENTS.CALL_HOST_TRANSFERRED) {
          const call = store.calls.get(event.callId)
          if (call && event.hostUserId !== undefined) {
            store.apply({
              ...call,
              hostUserId: event.hostUserId,
              roster: call.roster.map((member) => ({
                ...member,
                isHost: member.userId === event.hostUserId,
              })),
            })
            handled = true
          }
        }
        if (event.userId === userId) {
          if (
            [
              REALTIME_EVENTS.CALL_PARTICIPANT_ACCEPTED,
              REALTIME_EVENTS.CALL_PARTICIPANT_DECLINED,
              REALTIME_EVENTS.CALL_PARTICIPANT_MISSED,
            ].some((value) => value === name)
          )
            onDismiss(event.callId)
          if (name === REALTIME_EVENTS.CALL_PARTICIPANT_LEFT && event.joinAttemptId)
            store.stopAttempt(event.joinAttemptId)
        }
        if (name === REALTIME_EVENTS.CALL_HISTORY_UPDATED) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.calls.history })
          handled = true
        }
        if (name === REALTIME_EVENTS.CALL_TIMELINE_UPDATED && event.placeholderMessageId) {
          onTimeline(event.conversationId, event.placeholderMessageId)
        }
        if (name === REALTIME_EVENTS.CALL_TIMELINE_UPDATED) handled = true
        // Known roster entries and call summaries update immediately. Reconcile only
        // missing context, reconnect/focus, or an uncertain mutation outcome.
        if (!handled) schedule()
      }
      socket.on(name, handler)
      return { name, handler }
    })
    const membership = (raw: { conversationId?: string; userId?: string }) => {
      invalidate()
      for (const call of store.calls.values()) {
        if (call.conversationId === raw.conversationId && (!raw.userId || raw.userId === userId))
          store.remove(call.callId)
      }
      schedule()
    }
    socket.on(REALTIME_EVENTS.MEMBER_REMOVED, membership)
    socket.on(REALTIME_EVENTS.CONVERSATION_DISBANDED, membership)
    socket.on(REALTIME_EVENTS.READY, schedule)
    const onFocus = () => {
      if (!document.hidden) schedule()
    }
    window.addEventListener('online', schedule)
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    if (isChatSocketReady()) schedule()
    return () => {
      clearTimeout(timer)
      listeners.forEach(({ name, handler }) => socket.off(name, handler))
      socket.off(REALTIME_EVENTS.READY, schedule)
      socket.off(REALTIME_EVENTS.MEMBER_REMOVED, membership)
      socket.off(REALTIME_EVENTS.CONVERSATION_DISBANDED, membership)
      window.removeEventListener('online', schedule)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [store, userId, sync, invalidate, onIncoming, onDismiss, onTimeline, queryClient])
}
