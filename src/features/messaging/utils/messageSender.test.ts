import { describe, expect, it } from 'vitest'
import { resolveMessageSender } from './messageSender'

const context = { isGroup: false, peerName: 'Peer', peerAvatar: 'peer.png', unknownName: 'Unknown' }

describe('timeline sender identity', () => {
  it('uses the message sender rather than conversation metadata', () => {
    expect(
      resolveMessageSender(
        { fromMe: false, sender: ' Alice ', senderAvatarUrl: 'alice.png' },
        context,
      ),
    ).toEqual({ name: 'Alice', src: 'alice.png' })
  })

  it('falls back to the direct peer only for an incoming message with missing identity', () => {
    expect(resolveMessageSender({ fromMe: false }, context)).toEqual({
      name: 'Peer',
      src: 'peer.png',
    })
    expect(resolveMessageSender({ fromMe: true }, context)).toEqual({
      name: 'Unknown',
      src: undefined,
    })
  })

  it('keeps an explicit null photo instead of substituting an unrelated image', () => {
    expect(
      resolveMessageSender({ fromMe: false, sender: 'Alice', senderAvatarUrl: null }, context),
    ).toEqual({ name: 'Alice', src: null })
  })

  it.each([null, undefined])(
    'never uses the group image for a member with photo %s',
    (senderAvatarUrl) => {
      expect(
        resolveMessageSender(
          { fromMe: false, sender: 'Alice', senderAvatarUrl },
          { ...context, isGroup: true },
        ),
      ).toEqual({ name: 'Alice', src: senderAvatarUrl })
    },
  )

  it('does not identify an unknown group member as the group itself', () => {
    expect(resolveMessageSender({ fromMe: false }, { ...context, isGroup: true })).toEqual({
      name: 'Unknown',
      src: undefined,
    })
  })
})
