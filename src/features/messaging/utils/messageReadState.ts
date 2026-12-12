import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import { queryKeys } from '@/infrastructure/query/keys'
import type { ConversationResponse } from '@/features/conversation/types/conversation.types'
import type { MessageResponse, MessageTimelineResponse } from '../types/message.types'

type Position = { id: string; createdAt: number }
type State = {
  generation: number
  attempted: Map<string, Position>
  confirmed: Map<string, Position>
  refresh?: ReturnType<typeof setTimeout>
}
const states = new WeakMap<QueryClient, State>()
function state(client: QueryClient): State {
  const generation = useAuthStore.getState().generation
  let value = states.get(client)
  if (!value || value.generation !== generation) {
    if (value?.refresh) clearTimeout(value.refresh)
    value = { generation, attempted: new Map(), confirmed: new Map() }
    states.set(client, value)
  }
  return value
}
function position(client: QueryClient, conversationId: string, id: string): Position | null {
  const pages = client.getQueryData<InfiniteData<MessageTimelineResponse>>(
    queryKeys.chat.messages(conversationId),
  )
  const live = client.getQueryData<MessageResponse[]>(queryKeys.chat.liveMessages(conversationId))
  const message =
    pages?.pages.flatMap((page) => page.items).find((item) => item.id === id) ??
    live?.find((item) => item.id === id)
  const createdAt = message && Date.parse(message.createdAt)
  return createdAt !== undefined && Number.isFinite(createdAt) ? { id, createdAt } : null
}
function compare(a: Position, b: Position): number {
  return a.createdAt - b.createdAt || a.id.localeCompare(b.id)
}

/** Queue only forward progress, including while a previous request is pending. */
export function reserveVisibleRead(
  client: QueryClient,
  conversationId: string,
  id: string,
): boolean {
  const next = position(client, conversationId, id)
  if (!next) return false
  const value = state(client)
  const previous = value.attempted.get(conversationId)
  const confirmed = value.confirmed.get(conversationId)
  if ((previous && compare(next, previous) <= 0) || (confirmed && compare(next, confirmed) <= 0))
    return false
  value.attempted.set(conversationId, next)
  return true
}
export function releaseVisibleRead(client: QueryClient, conversationId: string, id: string): void {
  const value = state(client)
  if (value.attempted.get(conversationId)?.id === id) value.attempted.delete(conversationId)
}
export function confirmVisibleRead(client: QueryClient, conversationId: string, id: string): void {
  const next = position(client, conversationId, id)
  const value = state(client)
  const previous = value.confirmed.get(conversationId)
  if (next && (!previous || compare(next, previous) > 0)) value.confirmed.set(conversationId, next)
}
export function isMessageConfirmedRead(
  client: QueryClient,
  conversationId: string,
  message: MessageResponse,
): boolean {
  const cursor = state(client).confirmed.get(conversationId)
  return (
    !!cursor && compare({ id: message.id, createdAt: Date.parse(message.createdAt) }, cursor) <= 0
  )
}
/** Reconcile incomplete local unread counts once per burst, using the server snapshot. */
export function scheduleReadReconciliation(client: QueryClient): void {
  const value = state(client)
  if (value.refresh) return
  value.refresh = setTimeout(() => {
    value.refresh = undefined
    if (useAuthStore.getState().generation !== value.generation) return
    void client.invalidateQueries({ queryKey: queryKeys.chat.conversations })
  }, 400)
}

type InboxUpdater = (
  current: ConversationResponse[] | undefined,
) => ConversationResponse[] | undefined
const pendingInboxUpdates = new WeakMap<
  QueryClient,
  {
    generation: number
    query: object
    promise: Promise<void>
    updates: InboxUpdater[]
  }
>()

/** Serialize events behind a settling fetch, including an already resolved retryer. */
export function updateInboxCache(client: QueryClient, update: InboxUpdater): Promise<void> {
  const filters = { queryKey: queryKeys.chat.conversations, exact: true }
  const generation = useAuthStore.getState().generation
  const pending = pendingInboxUpdates.get(client)
  const query = client.getQueryCache().find(filters)
  if (pending && pending.generation === generation && pending.query === query) {
    pending.updates.push(update)
    return pending.promise
  }
  if (!query || !client.isFetching(filters)) {
    client.setQueryData(filters.queryKey, update)
    return Promise.resolve()
  }
  let latest = client.getQueryData<ConversationResponse[]>(filters.queryKey)
  const queue = { generation, query, promise: Promise.resolve(), updates: [update] }
  pendingInboxUpdates.set(client, queue)
  // Capture other manual writes as well, without treating a stale fetch result as newer.
  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (
      event.type === 'updated' &&
      event.query === query &&
      event.action.type === 'success' &&
      event.action.manual
    ) {
      latest = event.query.state.data as ConversationResponse[] | undefined
    }
  })
  const finish = () => {
    unsubscribe()
    if (pendingInboxUpdates.get(client) === queue) pendingInboxUpdates.delete(client)
  }
  queue.promise = client.cancelQueries(filters).then(
    () => {
      try {
        if (
          generation !== useAuthStore.getState().generation ||
          client.getQueryCache().find(filters) !== query
        )
          return
        // The fetch continuation has now settled. A cancel that arrived after its
        // retryer resolved can no longer overwrite these updates.
        if (latest !== undefined) client.setQueryData(filters.queryKey, latest)
        for (const updater of queue.updates) client.setQueryData(filters.queryKey, updater)
        scheduleReadReconciliation(client)
      } finally {
        // Close before yielding: later events must never append to a drained queue.
        finish()
      }
    },
    (error) => {
      finish()
      throw error
    },
  )
  // Quiet cancellation may revert the cache synchronously; retain manual writes
  // while the queued event updates wait for the fetch continuation.
  if (latest !== undefined) client.setQueryData(filters.queryKey, latest)
  return queue.promise
}
