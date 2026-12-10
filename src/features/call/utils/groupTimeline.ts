import type { InfiniteData, QueryClient } from '@tanstack/react-query'
import { queryKeys } from '@/infrastructure/query/keys'
import { getMessageWindow } from '@/features/messaging/api/message.api'
import { isMessageHidden } from '@/features/messaging/utils/messageVisibility'
import { useAuthStore } from '@/infrastructure/auth/auth-store'
import type {
  MessageResponse,
  MessageTimelineResponse,
} from '@/features/messaging/types/message.types'

/** Patch only the call field: reactions, read cursors and scroll pagination stay intact. */
export async function refreshGroupCallCard(
  client: QueryClient,
  conversationId: string,
  messageId: string,
) {
  const generation = useAuthStore.getState().generation
  if (isMessageHidden(client, conversationId, messageId)) return
  const window = await getMessageWindow(conversationId, messageId)
  if (
    useAuthStore.getState().generation !== generation ||
    isMessageHidden(client, conversationId, messageId)
  )
    return
  const fresh = window.items.find((message) => message.id === messageId)
  if (!fresh?.call) return
  const patch = (message: MessageResponse) =>
    message.id === messageId && !message.deletedAt ? { ...message, call: fresh.call } : message
  let found = false
  client.setQueryData<InfiniteData<MessageTimelineResponse>>(
    queryKeys.chat.messages(conversationId),
    (old) => {
      if (!old) return old
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          items: page.items.map((item) => {
            if (item.id === messageId) found = true
            return patch(item)
          }),
        })),
      }
    },
  )
  client.setQueryData<MessageResponse[]>(queryKeys.chat.liveMessages(conversationId), (old) => {
    if (old?.some((item) => item.id === messageId)) return old.map(patch)
    return found ? old : [...(old ?? []), fresh]
  })
}
