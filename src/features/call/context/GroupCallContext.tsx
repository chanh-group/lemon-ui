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
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { groupCallApi, keepaliveGroupLeave, keepaliveGroupReject } from '../api/group-call.api'
import { GROUP_CALL } from '../constants'
import { useGroupCallSync } from '../hooks/useGroupCallSync'
import { useGroupCallRealtime } from '../hooks/useGroupCallRealtime'
import { GroupCallState } from '../utils/groupCallState'
import {
  getCallPopup,
  openCallWindow,
  forgetCallPopup,
  restoreCallPopup,
} from '../utils/callWindow'
import {
  groupSessionSchema,
  readGroupSession,
  type GroupSessionMetadata,
} from '../utils/groupSession'
import { refreshGroupCallCard } from '../utils/groupTimeline'
import { playIncomingRingtone } from '../utils/callSounds'
import {
  isParticipating,
  type GroupIncomingPayload,
  type GroupCallIntent,
} from '../types/group-call.types'
import { GroupCallContext } from './group-call-context'

function persistParentSession(metadata: GroupSessionMetadata | null) {
  try {
    if (metadata) sessionStorage.setItem(GROUP_CALL.PARENT_SESSION_KEY, JSON.stringify(metadata))
    else sessionStorage.removeItem(GROUP_CALL.PARENT_SESSION_KEY)
  } catch {
    /* Popup polling and BE controller deadlines remain available without storage. */
  }
}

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
  const popupRef = useRef<Window | null>(null)
  const incomingRef = useRef<GroupIncomingPayload | null>(null)
  const isReloadingRef = useRef(false)
  const timelineRequests = useRef(new Map<string, { needsUpdate: boolean; generation: number }>())
  useEffect(() => {
    const requests = timelineRequests.current
    return () => requests.clear()
  }, [client])
  const [dismissedInvitations, setDismissedInvitations] = useState(() => new Set<string>())
  const dismiss = useCallback((callId: string) => {
    if (incomingRef.current?.callId === callId) incomingRef.current = null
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
      const requests = timelineRequests.current
      const key = JSON.stringify([conversationId, messageId])
      const generation = useAuthStore.getState().generation
      const pending = requests.get(key)
      if (pending?.generation === generation) {
        pending.needsUpdate = true
        return
      }
      const entry = { needsUpdate: false, generation }
      requests.set(key, entry)
      const isCurrent = () =>
        requests.get(key) === entry && useAuthStore.getState().generation === generation
      const run = async () => {
        try {
          do {
            entry.needsUpdate = false
            // A failed read must not discard a newer event queued while it was pending.
            await refreshGroupCallCard(client, conversationId, messageId).catch(() => undefined)
          } while (isCurrent() && entry.needsUpdate)
        } finally {
          if (requests.get(key) === entry) requests.delete(key)
        }
      }
      void run()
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
    incomingRef.current = incoming
  }, [incoming])
  useEffect(() => {
    if (!incoming?.callId || window.location.pathname.includes('/call/')) return
    // Keep playback and cleanup in the same effect so a React refresh/reconnect
    // restarts a still-pending invitation instead of retaining a stopped ringtone ID.
    return playIncomingRingtone()
  }, [incoming?.callId])
  useEffect(() => {
    if (!userId || window.location.pathname.includes('/call/')) return
    const saved = readGroupSession(GROUP_CALL.PARENT_SESSION_KEY)
    metadata.current = saved?.userId === userId ? saved : null
    if (!metadata.current) persistParentSession(null)
    if (metadata.current?.callId) store.track(metadata.current.callId)
    popupRef.current = metadata.current ? getCallPopup() : null
    let terminated = false
    const onReload = (event: KeyboardEvent) => {
      if (
        event.key === 'F5' ||
        ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r')
      )
        isReloadingRef.current = true
    }
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !event.source || event.source === window)
        return
      if (event.data?.type !== 'LEMON_GROUP_SESSION') return
      const parsed = groupSessionSchema.safeParse(event.data)
      if (!parsed.success || parsed.data.userId !== userId) return
      const popup = getCallPopup()
      if (popup && event.source !== popup) return
      if (!popup) {
        // After reload the Window reference is gone. Accept only the existing
        // session's same-origin call popup whose opener is this exact tab.
        const previous = metadata.current
        if (
          !previous ||
          previous.conversationId !== parsed.data.conversationId ||
          (previous.callId && previous.callId !== parsed.data.callId)
        )
          return
        try {
          const child = event.source as Window
          if (
            child.opener !== window ||
            child.location.pathname !== `/call/${parsed.data.conversationId}` ||
            !restoreCallPopup(child)
          )
            return
        } catch {
          return
        }
      }
      popupRef.current = event.source as Window
      metadata.current = parsed.data
      persistParentSession(parsed.data)
      if (parsed.data.callId) store.track(parsed.data.callId)
    }
    const onUnload = () => {
      if (isReloadingRef.current || terminated) return
      terminated = true
      // Like direct calls, parent unload does not terminate an open popup:
      // it also fires on toolbar refresh. The popup observes opener.closed.
      const invitation = incomingRef.current
      if (
        invitation &&
        !store.terminal.has(invitation.callId) &&
        !store.unavailable.has(invitation.callId)
      )
        keepaliveGroupReject(invitation.callId)
    }
    const timer = setInterval(() => {
      // A missing reference during parent reload does not mean the popup closed.
      if (!popupRef.current?.closed || !metadata.current) return
      const current = metadata.current
      metadata.current = null
      popupRef.current = null
      persistParentSession(null)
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
      if (!getCallPopup()) forgetCallPopup()
    }, GROUP_CALL.WINDOW_CHECK_MS)
    window.addEventListener('keydown', onReload)
    window.addEventListener('message', onMessage)
    window.addEventListener('pagehide', onUnload)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', onReload)
      window.removeEventListener('message', onMessage)
      window.removeEventListener('pagehide', onUnload)
      window.removeEventListener('beforeunload', onUnload)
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
