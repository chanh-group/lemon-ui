// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { useLiveKitGroupCall } from './useLiveKitGroupCall'
import { deferred } from '../testing/groupFixtures'

const sdk = vi.hoisted(() => ({
  rooms: [] as any[],
  audio: vi.fn(),
  video: vi.fn(),
  connect: vi.fn(),
}))
vi.mock('livekit-client', () => {
  class Room {
    state = 'disconnected'
    canPlaybackAudio = true
    listeners = new Map<string, Set<(...args: any[]) => void>>()
    remoteParticipants = new Map()
    localParticipant = {
      identity: 'local-attempt',
      isLocal: true,
      isSpeaking: false,
      isMicrophoneEnabled: false,
      isCameraEnabled: false,
      trackPublications: new Map(),
      getTrackPublication: vi.fn(),
      publishTrack: vi.fn().mockResolvedValue(undefined),
      unpublishTrack: vi.fn().mockResolvedValue(undefined),
    }
    constructor() {
      sdk.rooms.push(this)
    }
    on(name: string, listener: (...args: any[]) => void) {
      if (!this.listeners.has(name)) this.listeners.set(name, new Set())
      this.listeners.get(name)!.add(listener)
      return this
    }
    off(name: string, listener: (...args: any[]) => void) {
      this.listeners.get(name)?.delete(listener)
      return this
    }
    fire(name: string, ...args: unknown[]) {
      this.listeners.get(name)?.forEach((listener) => listener(...args))
    }
    async connect(...args: unknown[]) {
      await sdk.connect(...args)
      this.state = 'connected'
      this.fire('state', 'connected')
    }
    disconnect = vi.fn(() => {
      this.state = 'disconnected'
      this.fire('state', 'disconnected')
    })
    startAudio = vi.fn()
  }
  return {
    Room,
    createLocalAudioTrack: sdk.audio,
    createLocalVideoTrack: sdk.video,
    ConnectionState: {
      Connected: 'connected',
      Disconnected: 'disconnected',
      Reconnecting: 'reconnecting',
      SignalReconnecting: 'signalReconnecting',
    },
    Track: {
      Kind: { Audio: 'audio', Video: 'video' },
      Source: { Microphone: 'microphone', Camera: 'camera' },
    },
    RoomEvent: {
      TrackSubscribed: 'sub',
      TrackUnsubscribed: 'unsub',
      ParticipantConnected: 'join',
      ParticipantDisconnected: 'left',
      TrackMuted: 'muted',
      TrackUnmuted: 'unmuted',
      LocalTrackPublished: 'localPub',
      LocalTrackUnpublished: 'localUnpub',
      ActiveSpeakersChanged: 'speakers',
      TrackPublished: 'pub',
      TrackUnpublished: 'unpub',
      ConnectionStateChanged: 'state',
      AudioPlaybackStatusChanged: 'audio',
    },
  }
})
beforeEach(() => {
  vi.resetAllMocks()
  sdk.rooms.length = 0
  sdk.connect.mockResolvedValue(undefined)
})
afterEach(cleanup)
function track(kind = 'audio') {
  return { kind, stop: vi.fn(), detach: vi.fn(), mute: vi.fn(), unmute: vi.fn() }
}
describe('group LiveKit lifecycle', () => {
  it('reports CONNECTED but waits for BE confirmation before subscribing or capturing media', async () => {
    const onState = vi.fn()
    const { result } = renderHook(() => useLiveKitGroupCall(onState))
    await act(() => result.current.connect('wss://test', 'token', 'VIDEO'))
    const room = sdk.rooms[0]
    const publication = { setSubscribed: vi.fn() }
    act(() => {
      room.remoteParticipants.set('other', { trackPublications: new Map([['audio', publication]]) })
      room.fire('pub', publication)
    })
    expect(sdk.connect).toHaveBeenCalledWith('wss://test', 'token', { autoSubscribe: false })
    expect(onState).toHaveBeenCalledWith('CONNECTED')
    await act(() => result.current.toggle('audio'))
    expect(publication.setSubscribed).not.toHaveBeenCalled()
    expect(sdk.audio).not.toHaveBeenCalled()
    expect(sdk.video).not.toHaveBeenCalled()

    sdk.audio.mockResolvedValue(track())
    sdk.video.mockResolvedValue(track('video'))
    await act(async () => result.current.activateMedia())
    expect(publication.setSubscribed).toHaveBeenCalledWith(true)
    expect(room.localParticipant.publishTrack).toHaveBeenCalledTimes(2)
    const next = { setSubscribed: vi.fn() }
    act(() => room.fire('pub', next))
    expect(next.setSubscribed).toHaveBeenCalledWith(true)
    act(() => result.current.activateMedia())
    expect(sdk.audio).toHaveBeenCalledTimes(1)
    expect(sdk.video).toHaveBeenCalledTimes(1)
  })
  it('does not capture or subscribe if the call ends before BE confirms the join', async () => {
    const { result } = renderHook(() => useLiveKitGroupCall(vi.fn()))
    await act(() => result.current.connect('wss://test', 'token', 'VOICE'))
    const publication = { setSubscribed: vi.fn() }
    act(() => {
      result.current.disconnect()
      result.current.activateMedia()
      sdk.rooms[0].fire('pub', publication)
    })
    expect(sdk.audio).not.toHaveBeenCalled()
    expect(publication.setSubscribed).not.toHaveBeenCalled()
  })
  it('starts media when BE confirmation arrives before room.connect resolves', async () => {
    const pending = deferred<void>()
    sdk.connect.mockReturnValue(pending.promise)
    sdk.audio.mockResolvedValue(track())
    const { result } = renderHook(() => useLiveKitGroupCall(vi.fn()))
    let connecting!: Promise<void>
    act(() => {
      connecting = result.current.connect('wss://test', 'token', 'VOICE')
      result.current.activateMedia()
    })
    expect(sdk.audio).not.toHaveBeenCalled()
    await act(async () => {
      pending.resolve()
      await connecting
    })
    expect(sdk.audio).toHaveBeenCalledTimes(1)
  })
  it('does not publish after cleanup while an authorized permission prompt is pending', async () => {
    const prompt = deferred<ReturnType<typeof track>>()
    sdk.audio.mockReturnValue(prompt.promise)
    const onState = vi.fn()
    const { result } = renderHook(() => useLiveKitGroupCall(onState))
    await act(() => result.current.connect('wss://test', 'token', 'VOICE'))
    expect(onState).toHaveBeenCalledWith('CONNECTED')
    expect(sdk.rooms[0].localParticipant.publishTrack).not.toHaveBeenCalled()
    act(() => result.current.activateMedia())
    await act(() => result.current.toggle('audio'))
    expect(sdk.audio).toHaveBeenCalledTimes(1)
    act(() => result.current.disconnect())
    const late = track()
    await act(async () => {
      prompt.resolve(late)
      await prompt.promise
    })
    expect(late.stop).toHaveBeenCalled()
    expect(sdk.rooms[0].localParticipant.publishTrack).not.toHaveBeenCalled()
    expect(onState).not.toHaveBeenCalledWith('DISCONNECTED')
  })
  it('keeps a denied microphone/camera as a soft fallback while transport stays joined', async () => {
    sdk.audio.mockRejectedValue(new Error('denied'))
    sdk.video.mockRejectedValue(new Error('denied'))
    const { result } = renderHook(() => useLiveKitGroupCall(vi.fn()))
    await act(async () => {
      await result.current.connect('wss://test', 'token', 'VIDEO')
      result.current.activateMedia()
      await Promise.resolve()
    })
    expect(result.current.micError).toBe(true)
    expect(result.current.cameraError).toBe(true)
    expect(result.current.connectionState).toBe('connected')
  })
  it('preserves tracks for three identities and removes only the unsubscribed publication', async () => {
    sdk.audio.mockRejectedValue(new Error('denied'))
    const { result } = renderHook(() => useLiveKitGroupCall(vi.fn()))
    await act(() => result.current.connect('wss://test', 'token', 'VOICE'))
    await act(async () => result.current.activateMedia())
    const room = sdk.rooms[0]
    const people = ['a', 'b', 'c'].map((identity) => ({
      identity,
      isLocal: false,
      isSpeaking: identity === 'b',
      isMicrophoneEnabled: true,
      isCameraEnabled: true,
      trackPublications: new Map([
        ['audio', { trackSid: `${identity}-audio`, isMuted: false, track: track() }],
        ['video', { trackSid: `${identity}-video`, isMuted: false, track: track('video') }],
      ]),
    }))
    act(() => {
      people.forEach((person) => room.remoteParticipants.set(person.identity, person))
      room.fire('sub')
    })
    expect(result.current.participants.get('b')?.speaking).toBe(true)
    expect(result.current.participants.get('c')?.tracks.size).toBe(2)
    act(() => {
      people[0].trackPublications.delete('video')
      room.fire('unsub')
    })
    expect(result.current.participants.get('a')?.tracks.size).toBe(1)
    expect(result.current.participants.get('b')?.tracks.size).toBe(2)
    expect(result.current.participants.get('c')?.tracks.size).toBe(2)
  })
  it('disconnects a room that resolves after cleanup without capturing media', async () => {
    const pending = deferred<void>()
    sdk.connect.mockReturnValue(pending.promise)
    const { result } = renderHook(() => useLiveKitGroupCall(vi.fn()))
    let connecting!: Promise<void>
    act(() => {
      connecting = result.current.connect('wss://test', 'token', 'VOICE')
    })
    act(() => result.current.disconnect())
    await act(async () => {
      pending.resolve()
      await connecting
    })
    expect(sdk.audio).not.toHaveBeenCalled()
    expect(sdk.rooms[0].disconnect).toHaveBeenCalled()
  })
  it('reports DISCONNECTED if room connection fails before permissions', async () => {
    sdk.connect.mockRejectedValue(new Error('network'))
    const callback = vi.fn()
    const { result } = renderHook(() => useLiveKitGroupCall(callback))
    await act(async () => {
      await expect(result.current.connect('wss://test', 'token', 'VOICE')).rejects.toThrow(
        'network',
      )
    })
    expect(callback).toHaveBeenCalledWith('DISCONNECTED')
    expect(sdk.audio).not.toHaveBeenCalled()
  })
})
