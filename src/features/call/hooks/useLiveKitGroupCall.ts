import type { CallMedia } from '@/features/call/types/call.types'
import { CALL_MEDIA } from '@/features/call/constants'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Room,
  RoomEvent,
  ConnectionState,
  Track,
  createLocalAudioTrack,
  createLocalVideoTrack,
  type LocalTrack,
  type Participant,
  type RemoteTrackPublication,
} from 'livekit-client'
import type { GroupMediaState } from '../types/group-call.types'

export interface GroupMediaParticipant {
  identity: string
  local: boolean
  speaking: boolean
  microphoneEnabled: boolean
  cameraEnabled: boolean
  tracks: Map<string, Track>
}
export function collectGroupMedia(room: Room): Map<string, GroupMediaParticipant> {
  const result = new Map<string, GroupMediaParticipant>()
  const collect = (participant: Participant) => {
    const tracks = new Map<string, Track>()
    participant.trackPublications.forEach((publication) => {
      if (publication.track && !publication.isMuted)
        tracks.set(publication.trackSid, publication.track)
    })
    result.set(participant.identity, {
      identity: participant.identity,
      local: participant.isLocal,
      speaking: participant.isSpeaking,
      microphoneEnabled: participant.isMicrophoneEnabled,
      cameraEnabled: participant.isCameraEnabled,
      tracks,
    })
  }
  collect(room.localParticipant)
  room.remoteParticipants.forEach(collect)
  return result
}

export function useLiveKitGroupCall(onState: (state: GroupMediaState) => void) {
  const roomRef = useRef<Room | null>(null)
  const generation = useRef(0)
  const intentional = useRef(false)
  const callback = useRef(onState)
  const detach = useRef<(() => void) | null>(null)
  const authorizeMedia = useRef<(() => void) | null>(null)
  const mediaEnabled = useRef(false)
  const [participants, setParticipants] = useState<Map<string, GroupMediaParticipant>>(
    () => new Map(),
  )
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    ConnectionState.Disconnected,
  )
  const [micError, setMicError] = useState(false)
  const [cameraError, setCameraError] = useState(false)
  const [audioBlocked, setAudioBlocked] = useState(false)
  const [devicePending, setDevicePending] = useState(false)
  const pendingDevice = useRef(false)
  useEffect(() => {
    callback.current = onState
  }, [onState])

  const disconnect = useCallback(() => {
    intentional.current = true
    generation.current++
    authorizeMedia.current = null
    mediaEnabled.current = false
    const room = roomRef.current
    roomRef.current = null
    detach.current?.()
    detach.current = null
    if (room) {
      room.localParticipant.trackPublications.forEach((publication) => {
        publication.track?.detach()
        publication.track?.stop()
      })
      room.remoteParticipants.forEach((participant) =>
        participant.trackPublications.forEach((publication) => publication.track?.detach()),
      )
      void room.disconnect()
    }
    setParticipants(new Map())
    pendingDevice.current = false
    setDevicePending(false)
    setConnectionState(ConnectionState.Disconnected)
  }, [])

  const publish = useCallback(async (room: Room, kind: 'audio' | 'video', epoch: number) => {
    let track: LocalTrack | undefined
    const current = () =>
      roomRef.current === room && generation.current === epoch && !intentional.current
    try {
      track = kind === 'audio' ? await createLocalAudioTrack() : await createLocalVideoTrack()
      if (!current()) {
        track.stop()
        return
      }
      await room.localParticipant.publishTrack(track)
      if (!current()) {
        await room.localParticipant.unpublishTrack(track)
        track.stop()
        return
      }
      if (kind === 'audio') setMicError(false)
      else setCameraError(false)
      setParticipants(collectGroupMedia(room))
    } catch {
      track?.stop()
      if (current()) {
        if (kind === 'audio') setMicError(true)
        else setCameraError(true)
      }
    }
  }, [])

  const connect = useCallback(
    async (serverUrl: string, token: string, media: CallMedia) => {
      disconnect()
      intentional.current = false
      const epoch = generation.current
      const room = new Room({ adaptiveStream: true, dynacast: true })
      roomRef.current = room
      const current = () =>
        roomRef.current === room && generation.current === epoch && !intentional.current
      const refresh = () => {
        if (current()) setParticipants(collectGroupMedia(room))
      }
      const state = (value: ConnectionState) => {
        if (!current()) return
        setConnectionState(value)
        if (value === ConnectionState.Connected) callback.current('CONNECTED')
        if (value === ConnectionState.Reconnecting || value === ConnectionState.SignalReconnecting)
          callback.current('RECONNECTING')
        if (value === ConnectionState.Disconnected) callback.current('DISCONNECTED')
      }
      const audio = () => {
        if (current()) setAudioBlocked(!room.canPlaybackAudio)
      }
      let connected = false
      let authorized = false
      let started = false
      const subscribe = (publication: RemoteTrackPublication) => {
        if (current() && started) publication.setSubscribed(true)
      }
      const subscribeExisting = () => {
        room.remoteParticipants.forEach((participant) =>
          participant.trackPublications.forEach(subscribe),
        )
      }
      const startMedia = () => {
        if (!current() || !connected || !authorized || started) return
        started = true
        mediaEnabled.current = true
        subscribeExisting()
        pendingDevice.current = true
        setDevicePending(true)
        void Promise.allSettled([
          publish(room, 'audio', epoch),
          ...(media === CALL_MEDIA.VIDEO ? [publish(room, 'video', epoch)] : []),
        ]).finally(() => {
          if (current()) {
            pendingDevice.current = false
            setDevicePending(false)
          }
        })
      }
      authorizeMedia.current = () => {
        authorized = true
        startMedia()
      }
      const refreshEvents = [
        RoomEvent.TrackSubscribed,
        RoomEvent.TrackUnsubscribed,
        RoomEvent.ParticipantConnected,
        RoomEvent.ParticipantDisconnected,
        RoomEvent.TrackMuted,
        RoomEvent.TrackUnmuted,
        RoomEvent.LocalTrackPublished,
        RoomEvent.LocalTrackUnpublished,
        RoomEvent.ActiveSpeakersChanged,
        RoomEvent.TrackPublished,
        RoomEvent.TrackUnpublished,
      ] as const
      refreshEvents.forEach((event) => room.on(event, refresh))
      room.on(RoomEvent.ConnectionStateChanged, state)
      room.on(RoomEvent.AudioPlaybackStatusChanged, audio)
      room.on(RoomEvent.TrackPublished, subscribe)
      room.on(RoomEvent.ParticipantConnected, subscribeExisting)
      detach.current = () => {
        refreshEvents.forEach((event) => room.off(event, refresh))
        room.off(RoomEvent.ConnectionStateChanged, state)
        room.off(RoomEvent.AudioPlaybackStatusChanged, audio)
        room.off(RoomEvent.TrackPublished, subscribe)
        room.off(RoomEvent.ParticipantConnected, subscribeExisting)
      }
      try {
        await room.connect(serverUrl, token, { autoSubscribe: false })
        if (!current()) {
          void room.disconnect()
          return
        }
        // The session authorizes media as soon as this attempt's transport connects.
        connected = true
        refresh()
        audio()
        startMedia()
      } catch (error) {
        if (current()) {
          callback.current('DISCONNECTED')
          setConnectionState(ConnectionState.Disconnected)
        }
        throw error
      }
    },
    [disconnect, publish],
  )

  const activateMedia = useCallback(() => authorizeMedia.current?.(), [])

  const toggle = useCallback(
    async (kind: 'audio' | 'video') => {
      const room = roomRef.current
      if (
        !room ||
        !mediaEnabled.current ||
        room.state !== ConnectionState.Connected ||
        pendingDevice.current
      )
        return
      pendingDevice.current = true
      setDevicePending(true)
      const epoch = generation.current
      try {
        const source = kind === 'audio' ? Track.Source.Microphone : Track.Source.Camera
        const publication = room.localParticipant.getTrackPublication(source)
        if (publication?.track) {
          if (publication.isMuted) await publication.track.unmute()
          else await publication.track.mute()
          if (roomRef.current === room && generation.current === epoch)
            setParticipants(collectGroupMedia(room))
        } else await publish(room, kind, epoch)
      } catch {
        if (roomRef.current === room && generation.current === epoch) {
          if (kind === 'audio') setMicError(true)
          else setCameraError(true)
        }
      } finally {
        if (roomRef.current === room && generation.current === epoch) {
          pendingDevice.current = false
          setDevicePending(false)
        }
      }
    },
    [publish],
  )
  const enableAudio = useCallback(async () => {
    const room = roomRef.current
    if (room) {
      await room.startAudio()
      setAudioBlocked(!room.canPlaybackAudio)
    }
  }, [])
  useEffect(() => () => disconnect(), [disconnect])
  return {
    participants,
    connectionState,
    micError,
    cameraError,
    audioBlocked,
    devicePending,
    connect,
    activateMedia,
    disconnect,
    toggle,
    enableAudio,
  }
}
