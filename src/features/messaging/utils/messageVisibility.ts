import type { QueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/infrastructure/auth/auth-store'

// Keep successful private hides separate from loaded pages: absence from a page
// alone cannot distinguish a hidden message from a legitimate new call card.
const hiddenMessages = new WeakMap<QueryClient, { generation: number; ids: Set<string> }>()
const messageKey = (conversationId: string, messageId: string) =>
  JSON.stringify([conversationId, messageId])

function currentHiddenMessages(client: QueryClient) {
  const generation = useAuthStore.getState().generation
  let state = hiddenMessages.get(client)
  if (!state || state.generation !== generation) {
    state = { generation, ids: new Set() }
    hiddenMessages.set(client, state)
  }
  return state.ids
}

export function markMessageHidden(client: QueryClient, conversationId: string, messageId: string) {
  currentHiddenMessages(client).add(messageKey(conversationId, messageId))
}

export function isMessageHidden(client: QueryClient, conversationId: string, messageId: string) {
  return currentHiddenMessages(client).has(messageKey(conversationId, messageId))
}
