// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { MessageAttachmentItem } from '@/features/messaging/types/message.types'
import { DocumentPreviewModal } from './DocumentPreviewModal'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('never commits previous text or errors when switching documents', async () => {
  const requests: ((value: Response) => void)[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>((resolve) => requests.push(resolve))),
  )
  const attachment: MessageAttachmentItem = {
    id: '1',
    kind: 'FILE',
    fileName: 'one.txt',
    mimeType: 'text/plain',
    sizeBytes: 1,
    previewUrl: '/one',
    downloadUrl: '/one',
  }
  const snapshots: string[] = []
  function Preview({ url }: { url: string }) {
    useLayoutEffect(() => {
      snapshots.push(document.body.textContent || '')
    }, [url])
    return (
      <DocumentPreviewModal attachment={{ ...attachment, previewUrl: url }} onClose={() => {}} />
    )
  }
  const view = render(<Preview url="/one" />)
  await act(async () => {
    requests[0](new Response('old text'))
  })
  view.rerender(<Preview url="/two" />)
  expect(snapshots.at(-1)).not.toContain('old text')
  expect(snapshots.at(-1)).toContain('Đang tải nội dung văn bản...')
  await act(async () => {
    requests[1](new Response('', { status: 500 }))
  })
  await screen.findByText('HTTP 500')
  view.rerender(<Preview url="/three" />)
  expect(snapshots.at(-1)).not.toContain('HTTP 500')
  expect(snapshots.at(-1)).toContain('Đang tải nội dung văn bản...')
})

it('fetches only when the text URL changes, aborts stale requests and resets errors', async () => {
  const requests: { signal: AbortSignal; resolve: (value: Response) => void }[] = []
  const fetchMock = vi.fn(
    (_url: string, options: { signal: AbortSignal }) =>
      new Promise<Response>((resolve) => requests.push({ signal: options.signal, resolve })),
  )
  vi.stubGlobal('fetch', fetchMock)
  const attachment: MessageAttachmentItem = {
    id: '1',
    kind: 'FILE',
    fileName: 'one.txt',
    mimeType: 'text/plain',
    sizeBytes: 1,
    previewUrl: '/one',
    downloadUrl: '/one',
  }
  const view = render(<DocumentPreviewModal attachment={attachment} onClose={() => {}} />)
  view.rerender(<DocumentPreviewModal attachment={{ ...attachment }} onClose={() => {}} />)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  view.rerender(
    <DocumentPreviewModal attachment={{ ...attachment, previewUrl: '/two' }} onClose={() => {}} />,
  )
  expect(requests[0].signal.aborted).toBe(true)
  await act(async () => {
    requests[0].resolve(new Response('stale'))
  })
  expect(screen.queryByText('stale')).toBeNull()
  await act(async () => {
    requests[1].resolve(new Response('', { status: 500 }))
  })
  await screen.findByText('HTTP 500')
  view.rerender(
    <DocumentPreviewModal
      attachment={{ ...attachment, previewUrl: '/three' }}
      onClose={() => {}}
    />,
  )
  expect(screen.queryByText('HTTP 500')).toBeNull()
  expect(screen.getByText('Đang tải nội dung văn bản...')).toBeTruthy()
  await act(async () => {
    requests[2].resolve(new Response('fresh'))
  })
  await waitFor(() => expect(screen.getByText('fresh')).toBeTruthy())
  view.unmount()
  expect(requests[2].signal.aborted).toBe(true)
})

it('names the dialog, moves and restores focus, and closes on Escape', async () => {
  const attachment: MessageAttachmentItem = {
    id: '1',
    kind: 'FILE',
    fileName: 'report.bin',
    mimeType: 'application/octet-stream',
    sizeBytes: 1,
    previewUrl: '/report',
    downloadUrl: '/report',
  }
  const onClose = vi.fn()
  const view = render(
    <>
      <button>Open preview</button>
      <DocumentPreviewModal attachment={null} onClose={onClose} />
    </>,
  )
  const trigger = screen.getByRole('button', { name: 'Open preview' })
  trigger.focus()
  view.rerender(
    <>
      <button>Open preview</button>
      <DocumentPreviewModal attachment={attachment} onClose={onClose} />
    </>,
  )
  const dialog = screen.getByRole('dialog', { name: 'report.bin' })
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
  expect(within(dialog).getByRole('button', { name: 'Đóng (Esc)' })).toBeTruthy()
  trigger.focus()
  expect(dialog.contains(document.activeElement)).toBe(true)
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  expect(onClose).toHaveBeenCalledTimes(1)
  view.rerender(
    <>
      <button>Open preview</button>
      <DocumentPreviewModal attachment={null} onClose={onClose} />
    </>,
  )
  await waitFor(() => expect(document.activeElement).toBe(trigger))
})

it('closes via its close button and backdrop, but not clicks inside', async () => {
  const attachment: MessageAttachmentItem = {
    id: '1',
    kind: 'FILE',
    fileName: 'report.bin',
    mimeType: 'application/octet-stream',
    sizeBytes: 1,
    previewUrl: '/report',
    downloadUrl: '/report',
  }
  const onClose = vi.fn()
  render(<DocumentPreviewModal attachment={attachment} onClose={onClose} />)
  const dialog = screen.getByRole('dialog', { name: 'report.bin' })
  const overlay = document.querySelector('[data-slot="dialog-overlay"]')!
  expect(overlay.classList.contains('z-100')).toBe(true)
  expect(dialog.classList.contains('z-100')).toBe(true)
  expect(overlay.compareDocumentPosition(dialog) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(dialog)
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Đóng (Esc)' }))
  expect(onClose).toHaveBeenCalledTimes(1)
  // Radix installs its outside-pointer listener on the next task.
  await new Promise((resolve) => setTimeout(resolve, 0))
  fireEvent.pointerDown(overlay, { button: 0, pointerType: 'mouse' })
  fireEvent.click(overlay)
  expect(onClose).toHaveBeenCalledTimes(2)
})
