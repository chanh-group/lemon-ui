import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useAuth } from '@/features/auth/api'
import { groupCallApi, keepaliveGroupLeave } from '../api/group-call.api'
import { GROUP_CALL } from '../constants'
import { useGroupCallSync } from '../hooks/useGroupCallSync'
import { useGroupCallRealtime } from '../hooks/useGroupCallRealtime'
import { GroupCallState } from '../utils/groupCallState'
import { getCallPopup, openCallWindow, forgetCallPopup } from '../utils/callWindow'
import { groupSessionSchema, type GroupSessionMetadata } from '../utils/groupSession'
import { refreshGroupCallCard } from '../utils/groupTimeline'
import { playIncomingRingtone } from '../utils/callSounds'
import {
  isParticipating,
  type GroupIncomingPayload,
  type GroupCallIntent,
} from '../types/group-call.types'
import { GroupCallContext } from './group-call-context'

export function GroupCallProvider({ children }: { children: ReactNode }) {
  const { user, status } = useAuth()
  // A keyed scope discards callbacks and snapshots when the authenticated user changes.
  return (
    <GroupCallScope
      key={status === 'authenticated' ? (user?.id ?? 'loading') : status}
      userId={status === 'authenticated' ? (user?.id ?? '') : ''}
    >
      {children}
    </GroupCallScope>
  )
}
function GroupCallScope({ userId, children }: { userId: string; children: ReactNode }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [store] = useState(() => new GroupCallState())
  const revision = useSyncExternalStore(store.subscribe, store.getRevision)
  const { sync, invalidate, error } = useGroupCallSync(store)
  const [invitations, setInvitations] = useState<Map<string, GroupIncomingPayload>>(() => new Map())
  const [pending, setPending] = useState<string | null>(null)
  const pendingRef = useRef<string | null>(null)
  const metadata = useRef<GroupSessionMetadata | null>(null)
  const stopRingtone = useRef<(() => void) | null>(null)
  const ringingId = useRef<string | null>(null)
  const timelineRequests = useRef(new Map<string, Promise<void>>())
  const [dismissedInvitations, setDismissedInvitations] = useState(() => new Set<string>())
  const dismiss = useCallback((callId: string) => {
    setDismissedInvitations((old) => (old.has(callId) ? old : new Set(old).add(callId)))
    setInvitations((old) => {
      if (!old.has(callId)) return old
      const next = new Map(old)
      next.delete(callId)
      return next
    })
  }, [])
  const onIncoming = useCallback(
    (incoming: GroupIncomingPayload) => {
      if (store.terminal.has(incoming.callId) || store.unavailable.has(incoming.callId)) return
      setInvitations((old) =>
        old.has(incoming.callId) ? old : new Map(old).set(incoming.callId, incoming),
      )
    },
    [store],
  )
  const timeline = useCallback(
    (conversationId: string, messageId: string) => {
      if (timelineRequests.current.has(messageId)) return
      const request = refreshGroupCallCard(client, conversationId, messageId)
        .catch(() => undefined)
        .finally(() => timelineRequests.current.delete(messageId))
      timelineRequests.current.set(messageId, request)
    },
    [client],
  )
  useGroupCallRealtime({
    store,
    userId,
    sync,
    invalidate,
    onIncoming,
    onDismiss: dismiss,
    onTimeline: timeline,
  })
  const visibleInvitations = new Map(invitations)
  if (userId) {
    for (const call of store.calls.values()) {
      if (call.status !== 'COMPLETED' && call.myState === 'INVITED')
        visibleInvitations.set(call.callId, {
          kind: 'GROUP',
          callId: call.callId,
          conversationId: call.conversationId,
          caller: call.caller,
          media: call.media,
          ringExpiresAt: call.ringExpiresAt ?? call.serverTime,
          placeholderMessageId: call.placeholderMessageId,
        })
      else visibleInvitations.delete(call.callId)
    }
    for (const id of [...store.unavailable, ...store.terminal.keys(), ...dismissedInvitations])
      visibleInvitations.delete(id)
  }
  const incoming = [...visibleInvitations.values()][0] ?? null
  useEffect(() => {
    const id = window.location.pathname.includes('/call/') ? null : (incoming?.callId ?? null)
    if (id === ringingId.current) return
    stopRingtone.current?.()
    stopRingtone.current = id ? playIncomingRingtone() : null
    ringingId.current = id
  }, [incoming?.callId])
  useEffect(
    () => () => {
      stopRingtone.current?.()
    },
    [],
  )
  useEffect(() => {
    if (!userId) return
    const onMessage = (event: MessageEvent) => {
      const popup = getCallPopup()
      if (event.origin !== window.location.origin || !popup || event.source !== popup) return
      if (event.data?.type !== 'LEMON_GROUP_SESSION') return
      const parsed = groupSessionSchema.safeParse(event.data)
      if (!parsed.success || parsed.data.userId !== userId) return
      metadata.current = parsed.data
      if (parsed.data.callId) store.track(parsed.data.callId)
    }
    // Parent reload/close explicitly leaves, per product behavior. Child refresh uses Resume.
    const leave = () => {
      const current = metadata.current
      if (!current) return
      if (
        current.callId &&
        (store.terminal.has(current.callId) || store.unavailable.has(current.callId))
      )
        return
      if (current.callId && current.joinAttemptId)
        keepaliveGroupLeave(current.callId, current.joinAttemptId)
      try {
        getCallPopup()?.postMessage(
          {
            type: 'LEMON_GROUP_PARENT_LEAVE',
            conversationId: current.conversationId,
            callId: current.callId,
            joinAttemptId: current.joinAttemptId,
          },
          window.location.origin,
        )
      } catch {
        /* Closing window. */
      }
    }
    const timer = setInterval(() => {
      if (getCallPopup() || !metadata.current) return
      const current = metadata.current
      metadata.current = null
      if (
        current.callId &&
        current.joinAttemptId &&
        !store.terminal.has(current.callId) &&
        !store.unavailable.has(current.callId)
      ) {
        keepaliveGroupLeave(current.callId, current.joinAttemptId)
        void groupCallApi
          .leave(current.callId, { joinAttemptId: current.joinAttemptId, reason: 'WINDOW_CLOSED' })
          .then((call) => store.apply(call))
          .catch(() => {
            void sync().catch(() => undefined)
          })
      }
      forgetCallPopup()
    }, GROUP_CALL.WINDOW_CHECK_MS)
    window.addEventListener('message', onMessage)
    window.addEventListener('pagehide', leave)
    window.addEventListener('beforeunload', leave)
    return () => {
      clearInterval(timer)
      window.removeEventListener('message', onMessage)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('beforeunload', leave)
      leave()
    }
  }, [store, userId, sync])
  const open = useCallback(
    (
      conversationId: string,
      media: 'voice' | 'video',
      intent: GroupCallIntent = 'start',
      callId?: string,
    ) => {
      const current = getCallPopup()
      if (current) {
        current.focus()
        if (
          metadata.current?.conversationId !== conversationId ||
          (callId && metadata.current?.callId !== callId)
        ) {
          toast.info(t('groupCall.busy'))
          return false
        }
        return true
      }
      const existing = [...store.calls.values()].find(
        (call) => call.conversationId === conversationId && call.status !== 'COMPLETED',
      )
      const target = callId ?? existing?.callId
      const actualIntent =
        existing && isParticipating(existing)
          ? 'resume'
          : target && intent === 'start'
            ? 'join'
            : intent
      const popup = openCallWindow(
        conversationId,
        { media, state: 'ringing', groupIntent: actualIntent, callId: target },
        () => toast.warning(t('chat.popupBlockedNotice')),
      )
      if (popup && target) dismiss(target)
      return Boolean(popup)
    },
    [store, dismiss, t],
  )
  const reject = useCallback(
    async (callId: string) => {
      if (pendingRef.current) return
      pendingRef.current = callId
      setPending(callId)
      invalidate()
      try {
        store.apply(await groupCallApi.reject(callId))
        dismiss(callId)
      } catch {
        invalidate()
        try {
          await sync()
        } catch {
          /* Error is visible through syncError. */
        }
        toast.error(t('groupCall.unconfirmed'))
      } finally {
        pendingRef.current = null
        setPending(null)
      }
    },
    [store, dismiss, sync, invalidate, t],
  )
  const value = useMemo(
    () => ({
      store,
      revision,
      sync,
      invalidate,
      syncError: error,
      incoming,
      pending,
      open,
      reject,
    }),
    [store, revision, sync, invalidate, error, incoming, pending, open, reject],
  )
  return <GroupCallContext.Provider value={value}>{children}</GroupCallContext.Provider>
}
