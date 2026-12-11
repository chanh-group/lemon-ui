// @vitest-environment happy-dom
import { renderHook, cleanup, act } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { DESKTOP_MEDIA_QUERY, resolveReplyTarget, visibleLiveMessages } from './ChatShell'
import type { MessageResponse } from '@/features/messaging/types/message.types'

function message(id: string, createdAt: string): MessageResponse {
  return {
    id,
    conversationId: 'conversation',
    senderId: 'sender',
    kind: 'TEXT',
    body: id,
    replyToId: null,
    createdAt,
    editedAt: null,
    deletedAt: null,
  }
}

afterEach(cleanup)

it('uses mobile behavior below 48rem and desktop behavior at the boundary', () => {
  window.happyDOM.setWindowSize({ width: 767, height: 800 })
  const hook = renderHook(() => !useMediaQuery(DESKTOP_MEDIA_QUERY))
  expect(hook.result.current).toBe(true)
  act(() => {
    window.happyDOM.setWindowSize({ width: 768, height: 800 })
    window.dispatchEvent(new Event('resize'))
  })
  expect(hook.result.current).toBe(false)
})

describe('visibleLiveMessages', () => {
  const old = message('old', '2026-01-01T00:00:00.000Z')
  const newest = message('newest', '2026-01-03T00:00:00.000Z')
  const live = message('live', '2026-01-04T00:00:00.000Z')

  it('does not join realtime messages onto a window with missing newer pages', () => {
    expect(visibleLiveMessages([old], [live], false)).toEqual([])
  })

  it('hides cached live messages older than the loaded latest window', () => {
    expect(visibleLiveMessages([newest], [old, live], true)).toEqual([live])
  })

  it('keeps optimistic messages when the latest window is loaded', () => {
    const optimistic = message('temp-1', '2025-12-01T00:00:00.000Z')
    expect(visibleLiveMessages([newest], [optimistic], true)).toEqual([optimistic])
  })
})

describe('resolveReplyTarget', () => {
  const quoted = message('quoted', '2026-01-01T00:00:00.000Z')

  it('keeps the server target instead of rebuilding it from the timeline', () => {
    const serverTarget = {
      id: quoted.id,
      senderId: quoted.senderId,
      kind: 'IMAGE' as const,
      body: null,
      deletedAt: null,
      contentCategory: 'ATTACHMENT' as const,
      previewAttachment: {
        id: 'att-1',
        kind: 'IMAGE' as const,
        fileName: 'a.jpg',
        mimeType: 'image/jpeg',
        previewUrl: 'https://r2.test/a.jpg',
      },
    }
    const reply = {
      ...message('reply', '2026-01-02T00:00:00.000Z'),
      replyToId: quoted.id,
      replyTarget: serverTarget,
    }

    expect(resolveReplyTarget(reply, quoted)).toBe(serverTarget)
  })

  it('builds a complete target for a live event that omits it', () => {
    const live = { ...message('live', '2026-01-02T00:00:00.000Z'), replyToId: quoted.id }
    const revoked = {
      ...quoted,
      kind: 'IMAGE' as const,
      body: null,
      deletedAt: '2026-01-03T00:00:00.000Z',
    }

    expect(resolveReplyTarget(live, revoked)).toMatchObject({
      id: quoted.id,
      deletedAt: revoked.deletedAt,
      contentCategory: 'ATTACHMENT',
    })
  })

  it('leaves the target undefined so the quote can be fetched', () => {
    const live = { ...message('live', '2026-01-02T00:00:00.000Z'), replyToId: 'not-loaded' }

    expect(resolveReplyTarget(live, undefined)).toBeUndefined()
  })
})
