import type { ChatMessage } from '../types/message.types'

/** Sender identity belongs to the message, never to the group's name/avatar. */
export function resolveMessageSender(
  message: Pick<ChatMessage, 'sender' | 'senderAvatarUrl' | 'fromMe'>,
  {
    isGroup,
    peerName,
    peerAvatar,
    unknownName,
  }: {
    isGroup: boolean
    peerName: string
    peerAvatar?: string | null
    unknownName: string
  },
) {
  const canUsePeer = !isGroup && !message.fromMe
  return {
    name: message.sender?.trim() || (canUsePeer ? peerName : unknownName),
    src: message.senderAvatarUrl === undefined && canUsePeer ? peerAvatar : message.senderAvatarUrl,
  }
}
