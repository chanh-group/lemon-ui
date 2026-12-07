import type {
  MessageReactionItem,
  MessageReplyTarget,
  MessageResponse,
  MessageTimelineResponse,
} from '@/features/messaging/types/message.types'

export interface TimelineSyncEvents {
  hidden: Set<string>
  edits: Map<string, { body: string; editedAt: string }>
  revocations: Map<string, string>
  reactions: Map<string, MessageReactionItem[]>
}

export async function fetchTimelineChanges(
  initialCursor: string,
  fetchPage: (cursor: string) => Promise<MessageTimelineResponse>,
) {
  let cursor = initialCursor
  const seen = new Set([cursor])
  const messages = new Map<string, MessageResponse>()
  const created = new Set<string>()
  const removed = new Set<string>()

  for (;;) {
    const page = await fetchPage(cursor)
    if (page.resetRequired) return null
    if (!page.syncCursor || (page.hasMore && seen.has(page.syncCursor))) {
      throw new Error('Invalid timeline sync cursor')
    }
    page.items.forEach((message) => messages.set(message.id, message))
    page.createdIds?.forEach((id) => created.add(id))
    page.removedIds?.forEach((id) => removed.add(id))
    cursor = page.syncCursor
    if (!page.hasMore) return { cursor, messages, created, removed }
    seen.add(cursor)
  }
}

export function redactRevokedMessage(message: MessageResponse, deletedAt: string): MessageResponse {
  return {
    ...message,
    body: null,
    attachments: undefined,
    reactions: undefined,
    storyPreview: null,
    replyToId: null,
    replyTarget: null,
    isForwarded: false,
    deletedAt,
  }
}

export function redactRevokedReply(
  target: MessageReplyTarget,
  deletedAt: string,
): MessageReplyTarget {
  return { ...target, body: null, storyPreview: null, previewAttachment: undefined, deletedAt }
}

export function mergeTimelineEvents(
  messages: Map<string, MessageResponse>,
  events: TimelineSyncEvents,
) {
  for (const [id, message] of messages) {
    if (message.deletedAt) continue
    const deletedAt = events.revocations.get(id)
    if (deletedAt) {
      messages.set(id, redactRevokedMessage(message, deletedAt))
      continue
    }
    const edit = events.edits.get(id)
    const reactions = events.reactions.get(id)
    if (edit || reactions) {
      messages.set(id, {
        ...message,
        ...(edit && edit.editedAt > (message.editedAt ?? '') && edit),
        ...(reactions && { reactions }),
      })
    }
  }
}

export function updateSyncedReply(
  target: MessageReplyTarget | null | undefined,
  messages: Map<string, MessageResponse>,
  removed: Set<string>,
  events: TimelineSyncEvents,
) {
  if (!target) return target
  if (removed.has(target.id)) return null
  if (target.deletedAt) return target
  const updated = messages.get(target.id)
  const deletedAt = updated?.deletedAt ?? events.revocations.get(target.id)
  if (deletedAt) return redactRevokedReply(target, deletedAt)
  const source = updated ?? events.edits.get(target.id)
  return source && target.body !== source.body ? { ...target, body: source.body } : target
}

export function updateSyncedMessages(
  current: MessageResponse[],
  messages: Map<string, MessageResponse>,
  removed: Set<string>,
  events: TimelineSyncEvents,
) {
  return current.flatMap((message) => {
    if (removed.has(message.id)) return []
    const updated = messages.get(message.id)
    let value = message
    if (updated && !message.deletedAt) {
      const keepEdit =
        !updated.deletedAt && message.editedAt && message.editedAt > (updated.editedAt ?? '')
      value = {
        ...updated,
        ...(message.clientMsgId && { clientMsgId: message.clientMsgId }),
        ...(keepEdit && { body: message.body, editedAt: message.editedAt }),
        // Already cached messages can also have optimistic local reactions.
        ...(!updated.deletedAt &&
          events.reactions.has(message.id) && { reactions: message.reactions }),
      }
    }
    const knownRevokedReply =
      message.replyTarget?.deletedAt && message.replyToId === value.replyToId
    const replyTarget = updateSyncedReply(
      knownRevokedReply ? message.replyTarget : value.replyTarget,
      messages,
      removed,
      events,
    )
    return [replyTarget === value.replyTarget ? value : { ...value, replyTarget }]
  })
}

export async function fetchMissedMessages(
  after: string,
  fetchPage: (after: string) => Promise<MessageTimelineResponse>,
): Promise<MessageResponse[]> {
  const messages: MessageResponse[] = []
  let cursor = after
  const seen = new Set([cursor])

  while (true) {
    const page = await fetchPage(cursor)
    messages.push(...page.items)
    if (!page.hasMore) return messages
    if (!page.nextCursor || seen.has(page.nextCursor)) throw new Error('Invalid message cursor')
    cursor = page.nextCursor
    seen.add(cursor)
  }
}
