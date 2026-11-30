import {
  ArrowLeft01Icon as ArrowLeftData,
  CallIcon as PhoneData,
  Search01Icon as SearchData,
  CallIncoming01Icon as PhoneIncomingData,
  CallOutgoing01Icon as PhoneOutgoingData,
  Video01Icon as VideoData,
} from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { UserAvatar } from '@/components/common/UserAvatar'
import { ROUTES } from '@/config/constants'
import { cn } from '@/lib/utils'
import { useCall } from '@/features/call/context/CallContext'
import { useCallHistory } from '@/features/call/hooks/useCallHistory'
import { groupCallsByDay } from '@/features/call/utils/history'
import { useConversationsQuery } from '@/features/conversation/hooks/useConversations'
import type { CallEntry } from '@/features/call/types/call.types'
import { SideNav } from '@/features/shell/components/SideNav'
import { useSidebarPanel } from '@/features/shell/components/SidebarPanelContext'
import { CallsHeaderActions } from '@/features/call/components/CallsHeaderActions'

const ArrowLeft = createIcon(ArrowLeftData)
const Phone = createIcon(PhoneData)
const Search = createIcon(SearchData)
const PhoneIncoming = createIcon(PhoneIncomingData)
const PhoneOutgoing = createIcon(PhoneOutgoingData)
const Video = createIcon(VideoData)

const OUTCOME_KEYS: Record<CallEntry['outcome'], string> = {
  answered: 'chat.callAnsweredHistory',
  missed: 'chat.missedCall',
  cancelled: 'chat.callCancelledHistory',
  rejected: 'chat.callRejectedHistory',
  failed: 'chat.callFailedHistory',
  ongoing: 'chat.callOngoingHistory',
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
  const { open: sidebarOpen, toggle: toggleSidebar } = useSidebarPanel()
  const [query, setQuery] = useState('')
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const conversationsQuery = useConversationsQuery()
  const totalUnread = (conversationsQuery.data ?? []).reduce(
    (total, conversation) => total + conversation.unread,
    0,
  )
  const history = useCallHistory()
  const groups = useMemo(() => {
    const search = query.trim().toLocaleLowerCase(i18n.language)
    return groupCallsByDay(
      history.calls.filter(
        (call) => !search || call.name.toLocaleLowerCase(i18n.language).includes(search),
      ),
    )
  }, [history.calls, query, i18n.language])
  const selected = groups.find((group) => group.day === selectedDay)
  const labelDay = (day: string) =>
    formatDay(day, i18n.language, t('chat.today'), t('chat.yesterday'))
  const callBack = (call: CallEntry) => {
    if (!call.conversationId) return
    startCall({
      conversationId: call.conversationId,
      media: call.kind,
      peerName: call.name,
      peerAvatar: call.avatarUrl,
    })
  }

  return (
    <main className="flex h-dvh w-full overflow-hidden bg-background pb-16 text-foreground md:pb-0">
      <SideNav
        active="calls"
        totalUnread={totalUnread}
        onOpenSettings={() => navigate(ROUTES.settings)}
        onChange={(tab) =>
          navigate(tab === 'calls' ? ROUTES.calls : ROUTES.messages, { state: { tab } })
        }
        sidebarOpen={sidebarOpen}
        onToggleSidebar={toggleSidebar}
        mobileBarVisible={!selectedDay}
      />
      <aside
        className={cn(
          'h-full min-h-0 w-full min-w-0 flex-1 flex-col border-r border-border bg-card md:w-88 md:flex-none lg:w-100',
          selectedDay ? 'hidden md:flex' : 'flex',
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
            <h1 className="text-xl font-bold">{t('chat.calls')}</h1>
          </div>
          <CallsHeaderActions onNewCall={() => navigate(ROUTES.newCall)} />
        </header>
        <div className="px-4 pb-2 sm:px-5">
          <label className="chat-search flex items-center gap-2 rounded-full border border-border bg-muted px-3.5 py-2 focus-within:border-ring">
            <Search className="size-4.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setSelectedDay(null)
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
              <button className="mt-2 text-primary" onClick={() => void history.refetch()}>
                {t('common.retry')}
              </button>
            </div>
          ) : groups.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">
              {t('chat.noCalls')}
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {groups.map((group) => (
                <li key={group.day} role="listitem">
                  <button
                    type="button"
                    onClick={() => setSelectedDay(group.day)}
                    aria-current={selectedDay === group.day ? 'true' : undefined}
                    className={cn(
                      'chat-item w-full rounded-2xl px-4 py-3 text-left hover:bg-muted',
                      selectedDay === group.day && 'bg-secondary',
                    )}
                  >
                    <span className="block font-semibold">{labelDay(group.day)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {t('chat.loadedCallCount', { count: group.calls.length })} ·{' '}
                      {group.calls[0]?.name || t('chat.callUnknownPeer')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {history.hasNextPage && (
            <button
              type="button"
              disabled={history.isFetchingNextPage}
              onClick={() => void history.fetchNextPage()}
              className="mt-3 w-full rounded-xl px-4 py-2 text-sm text-primary hover:bg-muted disabled:opacity-50"
            >
              {history.isFetchingNextPage ? t('common.loading') : t('chat.loadMoreCalls')}
            </button>
          )}
          {history.isFetchNextPageError && (
            <p className="px-4 text-sm text-destructive">{t('chat.callsLoadError')}</p>
          )}
        </div>
      </aside>
      <section
        className={cn(
          'h-full min-h-0 min-w-0 flex-1 flex-col bg-background',
          selectedDay ? 'flex' : 'hidden md:flex',
        )}
        aria-label={t('chat.callDayDetails')}
      >
        {selected ? (
          <>
            <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border px-5">
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                aria-label={t('chat.backToCalls')}
                className="grid size-9 place-items-center rounded-xl hover:bg-muted md:hidden"
              >
                <ArrowLeft className="size-5" />
              </button>
              <div>
                <h2 className="font-semibold">{labelDay(selected.day)}</h2>
                <p className="text-xs text-muted-foreground">
                  {t('chat.loadedCallCount', { count: selected.calls.length })}
                </p>
              </div>
            </header>
            <ul className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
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
                      name={call.name || t('chat.callUnknownPeer')}
                      src={call.avatarUrl}
                      className="size-11"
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
                          call.direction === 'incoming' ? 'chat.incomingCall' : 'chat.outgoingCall',
                        )}
                        {' · '}
                        {t(call.kind === 'video' ? 'chat.callVideoLabel' : 'chat.callVoiceLabel')}
                        {' · '}
                        {t(
                          call.outcome === 'missed' && call.direction === 'outgoing'
                            ? 'chat.callNoAnswerHistory'
                            : OUTCOME_KEYS[call.outcome],
                        )}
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
                      disabled={!call.conversationId}
                      aria-label={t('chat.callBack', {
                        name: call.name || t('chat.callUnknownPeer'),
                      })}
                      className="grid size-11 shrink-0 place-items-center rounded-full text-brand-ink hover:bg-secondary disabled:opacity-40"
                    >
                      <Media className="size-5" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
              {history.hasNextPage && groups.at(-1)?.day === selected.day && (
                <li className="text-center">
                  <button
                    type="button"
                    disabled={history.isFetchingNextPage}
                    onClick={() => void history.fetchNextPage()}
                    className="rounded-xl px-4 py-2 text-sm text-primary hover:bg-muted disabled:opacity-50"
                  >
                    {history.isFetchingNextPage ? t('common.loading') : t('chat.loadMoreCalls')}
                  </button>
                </li>
              )}
            </ul>
          </>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            {selectedDay && (
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="text-sm text-primary md:hidden"
              >
                {t('chat.backToCalls')}
              </button>
            )}
            <Phone className="size-14 text-brand-ink" aria-hidden="true" />
            <p className="max-w-sm text-sm text-muted-foreground">{t('chat.selectCallDay')}</p>
          </div>
        )}
      </section>
    </main>
  )
}
