import { SIDEBAR_PANEL_WIDTH } from '@/features/shell/layout'
import {
  ArrowLeft01Icon as ArrowLeftData,
  CallIcon as PhoneData,
  Search01Icon as SearchData,
  CallIncoming01Icon as PhoneIncomingData,
  CallOutgoing01Icon as PhoneOutgoingData,
  Video01Icon as VideoData,
  Delete02Icon as DeleteData,
} from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
import { type InfiniteData, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { UserAvatar } from '@/components/common/UserAvatar'
import { CHAT_TAB_ROUTES, ROUTES } from '@/config/constants'
import { cn } from '@/lib/utils'
import { useCall } from '@/features/call/context/CallContext'
import { mapCallEntry, useCallHistory } from '@/features/call/hooks/useCallHistory'
import { callOutcomeLabelKey, groupCallsByPeerDay } from '@/features/call/utils/history'
import { callApi } from '@/features/call/api/call.api'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { queryKeys } from '@/infrastructure/query/keys'
import { useConversationsQuery } from '@/features/conversation/hooks/useConversations'
import type { CallEntry, CallListResponse } from '@/features/call/types/call.types'
import { useOptionalGroupCall } from '../context/group-call-context'
import { SideNav } from '@/features/shell/components/SideNav'
import { useSidebarPanel } from '@/features/shell/components/SidebarPanelContext'
import { CallsHeaderActions } from '@/features/call/components/CallsHeaderActions'

const ArrowLeft = createIcon(ArrowLeftData)
const Phone = createIcon(PhoneData)
const Search = createIcon(SearchData)
const PhoneIncoming = createIcon(PhoneIncomingData)
const PhoneOutgoing = createIcon(PhoneOutgoingData)
const Video = createIcon(VideoData)
const Delete = createIcon(DeleteData)

type HistoryDeletion = { kind: 'all' } | { kind: 'single'; callId: string }
type HistoryDeletionRequest = HistoryDeletion & { userId: string; generation: number }

interface SelectedCallGroup {
  key: string
  name: string
  day: string
}

function removeCallFromInfinitePages(
  data: InfiniteData<CallListResponse> | undefined,
  callId: string,
): InfiniteData<CallListResponse> | undefined {
  if (!data || !Array.isArray(data.pages)) return data
  return {
    ...data,
    pages: data.pages.map((page) =>
      page && Array.isArray(page.items)
        ? { ...page, items: page.items.filter((item) => item.id !== callId) }
        : page,
    ),
  }
}

function formatDay(day: string, language: string, today: string, yesterday: string): string {
  const [year, month, date] = day.split('-').map(Number)
  const value = new Date(year, month - 1, date)
  const now = new Date()
  const todayKey = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (value.getTime() === todayKey) return today
  const prior = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (value.getTime() === prior.getTime()) return yesterday
  return new Intl.DateTimeFormat(language, {
    day: 'numeric',
    month: 'long',
    year: year === now.getFullYear() ? undefined : 'numeric',
  }).format(value)
}

export function CallsView() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { startCall } = useCall()
  const groupCall = useOptionalGroupCall()
  const { open: sidebarOpen, toggle: toggleSidebar } = useSidebarPanel()
  const [query, setQuery] = useState('')
  const [selectedGroup, setSelectedGroup] = useState<SelectedCallGroup | null>(null)
  const selectedKey = selectedGroup?.key ?? null
  const [pendingDeletion, setHistoryDeletion] = useState<HistoryDeletionRequest | null>(null)
  const generation = useAuthStore((state) => state.generation)
  const queryClient = useQueryClient()
  const history = useCallHistory()
  const historyDeletion =
    pendingDeletion?.userId === history.userId && pendingDeletion?.generation === generation
      ? pendingDeletion
      : null
  const isClearingAll = historyDeletion?.kind === 'all'
  const deletionLabel = isClearingAll
    ? t('chat.clearCallHistory')
    : t('chat.deleteCallHistoryEntry')
  const mounted = useRef(false)
  const deletionInFlight = useRef(false)
  const currentUserIdRef = useRef(history.userId)
  const selectedGroupRef = useRef(selectedGroup)
  const mainRef = useRef<HTMLElement>(null)
  const callsHeadingRef = useRef<HTMLHeadingElement>(null)
  const detailSectionRef = useRef<HTMLElement>(null)
  const detailHeadingRef = useRef<HTMLHeadingElement>(null)
  const deleteTriggerRef = useRef<HTMLButtonElement>(null)
  const focusListAfterClose = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    currentUserIdRef.current = history.userId
    selectedGroupRef.current = selectedGroup
  }, [history.userId, selectedGroup])
  const clearSelectionIfConfirmedEmpty = (targetKey: readonly unknown[], userId?: string) => {
    const currentSelected = selectedGroupRef.current
    if (!currentSelected || !userId || userId !== currentUserIdRef.current) return
    const state = queryClient.getQueryState<InfiniteData<CallListResponse>>(targetKey)
    if (!state || state.status !== 'success' || state.fetchStatus !== 'idle') return
    const pages = state.data?.pages ?? []
    if (pages.at(-1)?.hasMore) return
    const remaining = groupCallsByPeerDay(
      pages.flatMap((page) => page.items).map((item) => mapCallEntry(item, userId)),
    )
    if (!remaining.some((group) => group.key === currentSelected.key)) {
      const focusedElement = document.activeElement
      focusListAfterClose.current =
        focusedElement === document.body || !!detailSectionRef.current?.contains(focusedElement)
      setSelectedGroup((group) => (group === currentSelected ? null : group))
    }
  }
  useEffect(() => {
    const targetKey = history.userId
      ? [...queryKeys.calls.history, history.userId]
      : queryKeys.calls.history
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated') return
      if (event.action.type !== 'success' || ('manual' in event.action && event.action.manual)) {
        return
      }
      const eventKey = event.query.queryKey
      if (
        eventKey.length !== targetKey.length ||
        targetKey.some((part, index) => eventKey[index] !== part)
      ) {
        return
      }
      clearSelectionIfConfirmedEmpty(targetKey, history.userId)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient, history.userId])
  const isCurrentSession = (action: HistoryDeletionRequest) =>
    action.userId === currentUserIdRef.current &&
    action.generation === useAuthStore.getState().generation
  const reconcilePreviousSession = (action: HistoryDeletionRequest) => {
    const currentUser = queryClient.getQueryData<{ id: string }>(queryKeys.me)
    const canRefetch =
      useAuthStore.getState().status === 'authenticated' && currentUser?.id === action.userId
    return queryClient.invalidateQueries({
      queryKey: [...queryKeys.calls.history, action.userId],
      exact: true,
      refetchType: canRefetch ? 'active' : 'none',
    })
  }
  const deleteHistory = useMutation({
    mutationFn: (action: HistoryDeletionRequest) =>
      action.kind === 'all' ? callApi.clearHistory() : callApi.deleteHistoryEntry(action.callId),
    onSuccess: async (_, action) => {
      if (!isCurrentSession(action)) {
        await reconcilePreviousSession(action)
        return
      }
      const target = { queryKey: [...queryKeys.calls.history, action.userId], exact: true }
      if (action.kind === 'all') {
        if (mounted.current) {
          setSelectedGroup(null)
          setQuery('')
          setHistoryDeletion(null)
        }
        await queryClient.resetQueries(target)
      } else {
        await queryClient.cancelQueries(target)
        if (!isCurrentSession(action)) {
          await reconcilePreviousSession(action)
          return
        }
        queryClient.setQueryData<InfiniteData<CallListResponse>>(target.queryKey, (old) =>
          removeCallFromInfinitePages(old, action.callId),
        )
        if (mounted.current) setHistoryDeletion(null)
        await queryClient.invalidateQueries(target)
      }
      if (mounted.current && isCurrentSession(action)) {
        toast.success(
          t(action.kind === 'all' ? 'chat.allCallHistoryDeleted' : 'chat.callHistoryDeleted'),
        )
      }
    },
    onError: (_, action) => {
      if (!isCurrentSession(action)) {
        void reconcilePreviousSession(action)
      } else if (mounted.current) {
        toast.error(
          t(action.kind === 'all' ? 'chat.clearCallHistoryError' : 'chat.callHistoryDeleteError'),
        )
      }
    },
    onSettled: () => {
      deletionInFlight.current = false
    },
  })
  const openHistoryDeletion = (action: HistoryDeletion, trigger: HTMLButtonElement | null) => {
    if (!history.userId || deletionInFlight.current) return
    deleteTriggerRef.current = trigger
    setHistoryDeletion({ ...action, userId: history.userId, generation })
  }
  const confirmHistoryDeletion = () => {
    if (!historyDeletion || deletionInFlight.current || !isCurrentSession(historyDeletion)) return
    deletionInFlight.current = true
    deleteHistory.mutate(historyDeletion)
  }
  const focusHistory = () => {
    const target = detailHeadingRef.current ?? callsHeadingRef.current
    target?.focus({ preventScroll: true })
    if (document.activeElement !== target) mainRef.current?.focus({ preventScroll: true })
  }
  const restoreDeletionFocus = (event: Event) => {
    event.preventDefault()
    if (!mounted.current) return
    const trigger = deleteTriggerRef.current
    deleteTriggerRef.current = null
    if (trigger?.isConnected && !trigger.disabled) trigger.focus({ preventScroll: true })
    if (document.activeElement !== trigger) focusHistory()
  }
  const historyBusy = history.isFetching || deleteHistory.isPending
  const loadMoreHistory = () => void history.fetchNextPage({ cancelRefetch: false })
  const retryHistory = () => {
    if (history.isFetchNextPageError) loadMoreHistory()
    else void history.refetch({ cancelRefetch: false })
  }
  const conversationsQuery = useConversationsQuery()
  const totalUnread = (conversationsQuery.data ?? []).reduce(
    (total, conversation) => total + conversation.unread,
    0,
  )
  const allGroups = useMemo(() => {
    return groupCallsByPeerDay(
      history.calls.map((call) => {
        if (call.callKind !== 'GROUP') return call
        const conversation = conversationsQuery.data?.find(
          (item) => item.id === call.conversationId,
        )
        return {
          ...call,
          name: conversation?.name ?? t('groupCall.fallbackName'),
          avatarUrl: conversation?.avatarUrl,
        }
      }),
    )
  }, [history.calls, conversationsQuery.data, t])
  const groups = useMemo(() => {
    const search = query.trim().toLocaleLowerCase(i18n.language)
    if (!search) return allGroups
    return allGroups.filter((group) => group.name.toLocaleLowerCase(i18n.language).includes(search))
  }, [allGroups, query, i18n.language])
  const activeSelectedGroup = selectedGroup
  const selected = activeSelectedGroup
    ? allGroups.find((group) => group.key === activeSelectedGroup.key)
    : undefined
  const detailListRef = useRef<HTMLUListElement>(null)
  useLayoutEffect(() => {
    const el = detailListRef.current
    if (!el) return
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight)
    if (el.scrollTop > maxScroll) el.scrollTop = maxScroll
  }, [selected?.calls.length])
  useLayoutEffect(() => {
    if (detailListRef.current) detailListRef.current.scrollTop = 0
    if (!selectedKey && focusListAfterClose.current) focusHistory()
    focusListAfterClose.current = false
  }, [selectedKey])
  const labelDay = (day: string) =>
    formatDay(day, i18n.language, t('chat.today'), t('chat.yesterday'))
  const callBack = (call: CallEntry) => {
    if (
      !call.conversationId ||
      (call.callKind !== 'GROUP' && !call.relationship?.permissions.startCall)
    )
      return
    if (call.callKind === 'GROUP') {
      groupCall?.open(
        call.conversationId,
        call.kind,
        call.groupOpen ? 'join' : 'start',
        call.groupOpen ? call.id : undefined,
      )
      return
    }
    startCall({
      conversationId: call.conversationId,
      media: call.kind,
      peerName: call.name,
      peerAvatar: call.avatarUrl,
    })
  }

  return (
    <main
      ref={mainRef}
      tabIndex={-1}
      className="flex h-dvh w-full overflow-hidden bg-background pb-16 text-foreground md:pb-0"
    >
      <SideNav
        active="calls"
        totalUnread={totalUnread}
        onOpenSettings={() => navigate(ROUTES.settings)}
        onChange={(tab) => navigate(CHAT_TAB_ROUTES[tab])}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={toggleSidebar}
        mobileBarVisible={!activeSelectedGroup}
      />
      <aside
        className={cn(
          'h-full min-h-0 w-full min-w-0 flex-1 flex-col border-r border-border bg-card',
          SIDEBAR_PANEL_WIDTH,
          activeSelectedGroup ? 'hidden md:flex' : 'flex',
          !sidebarOpen && 'md:hidden',
        )}
        aria-label={t('chat.calls')}
      >
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 px-4 pt-3 pb-1 sm:px-5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate(ROUTES.messages)}
              aria-label={t('chat.backToMessages')}
              className="grid size-9 place-items-center rounded-xl text-muted-foreground hover:bg-muted md:hidden"
            >
              <ArrowLeft className="size-5" aria-hidden="true" />
            </button>
            <h1 ref={callsHeadingRef} tabIndex={-1} className="text-xl font-bold">
              {t('chat.calls')}
            </h1>
          </div>
          <CallsHeaderActions
            onNewCall={() => navigate(ROUTES.newCall)}
            onClearHistory={() => openHistoryDeletion({ kind: 'all' }, null)}
            canClearHistory={
              Boolean(history.userId) &&
              !deleteHistory.isPending &&
              (history.hasNextPage || history.calls.some((call) => call.outcome !== 'ongoing'))
            }
          />
        </header>
        <div className="px-4 pb-2 sm:px-5">
          <label className="chat-search flex items-center gap-2 rounded-full border border-border bg-muted px-3.5 py-2 focus-within:border-ring">
            <Search className="size-4.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setSelectedGroup(null)
              }}
              placeholder={t('chat.searchLoadedCalls')}
              aria-label={t('chat.searchLoadedCalls')}
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </label>
        </div>
        <div
          className="min-h-0 flex-1 overflow-y-auto px-2 pb-4"
          role="list"
          aria-label={t('chat.calls')}
        >
          {history.isPending ? (
            <div aria-label={t('common.loading')} className="flex flex-col gap-2 px-2 py-2">
              {[0, 1, 2].map((item) => (
                <div key={item} className="h-16 animate-pulse rounded-2xl bg-muted" />
              ))}
            </div>
          ) : history.isError && !history.data ? (
            <div className="px-4 py-6 text-sm">
              <p>{t('chat.callsLoadError')}</p>
              <button disabled={historyBusy} className="mt-2 text-primary" onClick={retryHistory}>
                {t('common.retry')}
              </button>
            </div>
          ) : groups.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">
              {t('chat.noCalls')}
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {groups.map((group, index) => (
                <li key={group.key} role="listitem">
                  {(index === 0 || groups[index - 1].day !== group.day) && (
                    <h2 className="px-4 pt-3 pb-1 text-xs font-semibold text-muted-foreground">
                      {labelDay(group.day)}
                    </h2>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedGroup({ key: group.key, name: group.name, day: group.day })
                    }
                    aria-current={activeSelectedGroup?.key === group.key ? 'true' : undefined}
                    className={cn(
                      'chat-item flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left hover:bg-muted',
                      activeSelectedGroup?.key === group.key && 'bg-secondary',
                    )}
                  >
                    <UserAvatar
                      size={44}
                      name={group.name || t('chat.callUnknownPeer')}
                      src={group.avatarUrl}
                      className="shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {group.name || t('chat.callUnknownPeer')}
                        {group.calls.length > 1 && ` (${group.calls.length})`}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {t(callOutcomeLabelKey(group.calls[0].outcome, group.calls[0].direction))}
                        {' · '}
                        {new Intl.DateTimeFormat(i18n.language, {
                          hour: '2-digit',
                          minute: '2-digit',
                        }).format(new Date(group.calls[0].startedAt))}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {history.isFetchNextPageError && (
            <p className="px-4 text-sm text-destructive">{t('chat.callsLoadError')}</p>
          )}
          {history.hasNextPage && (
            <button
              type="button"
              disabled={historyBusy}
              onClick={loadMoreHistory}
              className="mt-3 w-full rounded-xl px-4 py-2 text-sm text-primary hover:bg-muted disabled:opacity-50"
            >
              {t(
                history.isFetchingNextPage
                  ? 'common.loading'
                  : history.isFetchNextPageError
                    ? 'common.retry'
                    : 'chat.loadMoreCalls',
              )}
            </button>
          )}
        </div>
      </aside>
      <section
        ref={detailSectionRef}
        className={cn(
          'h-full min-h-0 min-w-0 flex-1 flex-col bg-background',
          activeSelectedGroup ? 'flex' : 'hidden md:flex',
        )}
        aria-label={t('chat.callDayDetails')}
      >
        {activeSelectedGroup ? (
          <>
            <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border px-5">
              <button
                type="button"
                onClick={() => setSelectedGroup(null)}
                aria-label={t('chat.backToCalls')}
                className="grid size-9 place-items-center rounded-xl hover:bg-muted md:hidden"
              >
                <ArrowLeft className="size-5" />
              </button>
              <div>
                <h2 ref={detailHeadingRef} tabIndex={-1} className="font-semibold">
                  {(selected?.name ?? activeSelectedGroup.name) || t('chat.callUnknownPeer')}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {labelDay(selected?.day ?? activeSelectedGroup.day)} ·{' '}
                  {t('chat.loadedCallCount', { count: selected?.calls.length ?? 0 })}
                </p>
              </div>
            </header>
            {selected ? (
              <ul ref={detailListRef} className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
                {history.isError && (
                  <li className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                    <span>{t('chat.callsLoadError')}</span>
                    <button
                      type="button"
                      disabled={historyBusy}
                      onClick={retryHistory}
                      className="shrink-0 font-medium underline"
                    >
                      {t('common.retry')}
                    </button>
                  </li>
                )}
                {selected.calls.map((call) => {
                  const Direction = call.direction === 'incoming' ? PhoneIncoming : PhoneOutgoing
                  const Media = call.kind === 'video' ? Video : Phone
                  const time = new Intl.DateTimeFormat(i18n.language, {
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(new Date(call.startedAt))
                  return (
                    <li
                      key={call.id}
                      className="mb-2 flex items-center gap-3 rounded-2xl border border-border p-3"
                    >
                      <UserAvatar
                        size={44}
                        name={call.name || t('chat.callUnknownPeer')}
                        src={call.avatarUrl}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">
                          {call.name || t('chat.callUnknownPeer')}
                        </p>
                        <p
                          className={cn(
                            'flex flex-wrap items-center gap-1 text-xs text-muted-foreground',
                            call.outcome === 'missed' && 'text-destructive',
                          )}
                        >
                          <Direction className="size-3.5" aria-hidden="true" />
                          {t(
                            call.direction === 'incoming'
                              ? 'chat.incomingCall'
                              : 'chat.outgoingCall',
                          )}
                          {' · '}
                          {t(call.kind === 'video' ? 'chat.callVideoLabel' : 'chat.callVoiceLabel')}
                          {' · '}
                          {t(callOutcomeLabelKey(call.outcome, call.direction))}
                          {' · '}
                          {time}
                          {call.answeredAt &&
                            call.outcome === 'answered' &&
                            ` · ${t('chat.callDuration')}: ${Math.floor(call.durationSecs / 60)}:${String(call.durationSecs % 60).padStart(2, '0')}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => callBack(call)}
                        disabled={
                          !call.conversationId ||
                          (call.callKind !== 'GROUP' && !call.relationship?.permissions.startCall)
                        }
                        aria-label={t('chat.callBack', {
                          name: call.name || t('chat.callUnknownPeer'),
                        })}
                        className="grid size-11 shrink-0 place-items-center rounded-full text-brand-ink hover:bg-secondary disabled:opacity-40"
                      >
                        <Media className="size-5" aria-hidden="true" />
                      </button>
                      {call.outcome !== 'ongoing' && (
                        <button
                          type="button"
                          disabled={deleteHistory.isPending || !history.userId}
                          onClick={(event) =>
                            openHistoryDeletion(
                              { kind: 'single', callId: call.id },
                              event.currentTarget,
                            )
                          }
                          aria-label={t('chat.deleteCallHistoryEntry')}
                          title={t('chat.deleteCallHistoryEntry')}
                          className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-50"
                        >
                          <Delete className="size-4" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  )
                })}
                {history.hasNextPage && !history.isFetchNextPageError && (
                  <li className="text-center">
                    <button
                      type="button"
                      disabled={historyBusy}
                      onClick={loadMoreHistory}
                      className="rounded-xl px-4 py-2 text-sm text-primary hover:bg-muted disabled:opacity-50"
                    >
                      {history.isFetchingNextPage ? t('common.loading') : t('chat.loadMoreCalls')}
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                <p className="max-w-sm text-sm text-muted-foreground">
                  {history.isError ? t('chat.callsLoadError') : t('chat.noLoadedCallsInGroup')}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {history.hasNextPage && !history.isFetchNextPageError && (
                    <button
                      type="button"
                      disabled={historyBusy}
                      onClick={loadMoreHistory}
                      className="rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground hover:opacity-90 disabled:opacity-50"
                    >
                      {history.isFetchingNextPage ? t('common.loading') : t('chat.loadMoreCalls')}
                    </button>
                  )}
                  {(history.isError || history.isFetchNextPageError) && (
                    <button
                      type="button"
                      disabled={historyBusy}
                      onClick={retryHistory}
                      className="rounded-xl border border-border px-4 py-2 text-sm hover:bg-muted"
                    >
                      {t('common.retry')}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedGroup(null)}
                    className="rounded-xl px-4 py-2 text-sm text-primary hover:bg-muted"
                  >
                    {t('chat.backToCalls')}
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <Phone className="size-14 text-brand-ink" aria-hidden="true" />
            <p className="max-w-sm text-sm text-muted-foreground">{t('chat.selectCallDay')}</p>
          </div>
        )}
      </section>
      <Dialog
        open={historyDeletion !== null}
        onOpenChange={(open) => !open && !deletionInFlight.current && setHistoryDeletion(null)}
      >
        <DialogContent
          className="max-w-sm"
          onCloseAutoFocus={restoreDeletionFocus}
          showCloseButton={!deleteHistory.isPending}
        >
          <DialogHeader>
            <DialogTitle>{deletionLabel}</DialogTitle>
            <DialogDescription>
              {t(isClearingAll ? 'chat.clearCallHistoryConfirm' : 'chat.deleteCallHistoryConfirm')}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={deleteHistory.isPending}
              onClick={() => setHistoryDeletion(null)}
              className="rounded-xl px-4 py-2 text-sm hover:bg-muted disabled:opacity-50"
            >
              {t('chat.cancel')}
            </button>
            <button
              type="button"
              disabled={deleteHistory.isPending}
              onClick={confirmHistoryDeletion}
              className="rounded-xl bg-destructive px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {deleteHistory.isPending ? t('common.loading') : deletionLabel}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  )
}
