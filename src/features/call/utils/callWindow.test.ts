// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { openCallWindow, forgetCallPopup, restoreCallPopup, getCallPopup } from './callWindow'

describe('openCallWindow', () => {
  beforeEach(() => {
    forgetCallPopup()
    vi.clearAllMocks()
    window.sessionStorage.clear()
    window.localStorage.clear()
  })

  it('never appends peerAvatar to URL search params to avoid HTTP 431', () => {
    const mockOpen = vi.fn().mockReturnValue({ focus: vi.fn(), closed: false })
    vi.stubGlobal('open', mockOpen)

    const largeDataUrl = 'data:image/png;base64,' + 'A'.repeat(5000)
    openCallWindow('conv-123', {
      media: 'video',
      state: 'ringing',
      peerName: 'Lemon User',
      peerAvatar: largeDataUrl,
    })

    expect(mockOpen).toHaveBeenCalledTimes(1)
    const openedUrl = new URL(mockOpen.mock.calls[0][0])

    // URL query string should NOT contain peerAvatar
    expect(openedUrl.searchParams.get('peerAvatar')).toBeNull()
    expect(openedUrl.searchParams.get('media')).toBe('video')
    expect(openedUrl.searchParams.get('state')).toBe('ringing')
    expect(openedUrl.searchParams.get('peerName')).toBe('Lemon User')
    expect(openedUrl.searchParams.has('popup')).toBe(false)

    // Stored safely in localStorage / sessionStorage
    const stored = JSON.parse(window.localStorage.getItem('lemon_call_peer_conv-123') || '{}')
    expect(stored.peerAvatar).toBe(largeDataUrl)
    expect(stored.peerName).toBe('Lemon User')
  })

  it('calls onPopupBlocked when popup window is blocked by browser', () => {
    const mockOpen = vi.fn().mockReturnValue(null)
    vi.stubGlobal('open', mockOpen)
    const onBlocked = vi.fn()

    const win = openCallWindow(
      'conv-456',
      {
        media: 'voice',
        state: 'ringing',
      },
      onBlocked,
    )

    expect(mockOpen).toHaveBeenCalledTimes(1)
    expect(onBlocked).toHaveBeenCalledTimes(1)
    expect(win).toBeNull()
  })
  it('marks group popup URLs so Close remains available after the parent disappears', () => {
    const open = vi.fn().mockReturnValue({ closed: false, focus: vi.fn() })
    vi.stubGlobal('open', open)
    openCallWindow('conv-123', { media: 'voice', state: 'ringing', groupIntent: 'accept' })
    const url = new URL(open.mock.calls[0][0])
    expect(url.searchParams.get('popup')).toBe('1')
    expect(url.searchParams.get('intent')).toBe('accept')
  })
  it('focuses the restored group popup instead of opening a second call window', () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    const popup = { closed: false, focus: vi.fn() } as unknown as Window
    expect(restoreCallPopup(popup)).toBe(true)
    expect(openCallWindow('conv', { media: 'voice', state: 'ringing', groupIntent: 'start' })).toBe(
      popup,
    )
    expect(popup.focus).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
    expect(restoreCallPopup({ closed: false } as Window)).toBe(false)
    expect(getCallPopup()).toBe(popup)
  })
})
