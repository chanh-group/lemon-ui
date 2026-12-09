import { useEffect, useRef } from 'react'
import { Track } from 'livekit-client'
import { useTranslation } from 'react-i18next'
import { MicOff, Crown, Volume2, VolumeX } from 'lucide-react'
import { UserAvatar } from '@/components/common/UserAvatar'
import { cn } from '@/lib/utils'
import type { GroupCallRosterMember } from '../../types/group-call.types'
import type { GroupMediaParticipant } from '../../hooks/useLiveKitGroupCall'

function MediaTrack({
  track,
  audio,
  speakerOn,
}: {
  track: Track
  audio: boolean
  speakerOn: boolean
}) {
  const element = useRef<HTMLMediaElement | null>(null)
  useEffect(() => {
    const target = element.current
    if (!target) return
    track.attach(target)
    // LiveKit attach can change muted; video must never duplicate the audio sink.
    target.muted = !audio || !speakerOn
    return () => {
      track.detach(target)
    }
  }, [track, audio, speakerOn])
  if (audio)
    return (
      <audio
        ref={(node) => {
          element.current = node
        }}
        autoPlay
        playsInline
        muted={!speakerOn}
      />
    )
  return (
    <video
      ref={(node) => {
        element.current = node
      }}
      autoPlay
      playsInline
      muted
      className="absolute inset-0 h-full w-full object-cover"
    />
  )
}
export function GroupParticipantAudio({
  media,
  speakerOn,
}: {
  media?: GroupMediaParticipant
  speakerOn: boolean
}) {
  return (
    <>
      {[...(media?.tracks.entries() ?? [])]
        .filter(([, track]) => track.kind === Track.Kind.Audio)
        .map(([sid, track]) => (
          <MediaTrack key={sid} track={track} audio speakerOn={speakerOn} />
        ))}
    </>
  )
}

export function GroupParticipantTile({
  member,
  media,
  speakerOn,
  audioMuted,
  onToggleAudio,
  local,
  className,
}: {
  member: GroupCallRosterMember
  media?: GroupMediaParticipant
  speakerOn: boolean
  audioMuted: boolean
  onToggleAudio: () => void
  local: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const video = [...(media?.tracks.values() ?? [])].find((track) => track.kind === Track.Kind.Video)
  const name = member.fullName || member.username
  const muted = !speakerOn || audioMuted
  const audioLabel = t(muted ? 'groupCall.participantAudioOn' : 'groupCall.participantAudioOff', {
    name,
  })
  return (
    <article
      className={cn(
        'relative flex h-full min-h-0 items-center justify-center overflow-hidden rounded-3xl border bg-white/5',
        media?.speaking ? 'border-emerald-400 ring-2 ring-emerald-400/50' : 'border-white/10',
        className,
      )}
      aria-label={name}
    >
      {video ? (
        <MediaTrack track={video} audio={false} speakerOn={false} />
      ) : (
        <UserAvatar
          name={name}
          src={member.avatarUrl}
          className="size-[clamp(2.25rem,10vh,5rem)]"
        />
      )}
      {!local && (
        <>
          <GroupParticipantAudio media={media} speakerOn={!muted} />
          <button
            type="button"
            aria-label={audioLabel}
            title={audioLabel}
            aria-pressed={muted}
            disabled={!speakerOn}
            onClick={onToggleAudio}
            className={cn(
              'absolute top-3 left-3 z-10 grid size-8 cursor-pointer place-items-center rounded-full border border-white/15 bg-black/45 backdrop-blur-sm transition hover:bg-black/65 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70 disabled:cursor-default disabled:opacity-50',
              muted ? 'text-amber-300' : 'text-white/80',
            )}
          >
            {muted ? (
              <VolumeX className="size-4" aria-hidden="true" />
            ) : (
              <Volume2 className="size-4" aria-hidden="true" />
            )}
          </button>
        </>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/80 to-transparent px-4 pt-9 pb-3 text-sm">
        {member.isHost && (
          <Crown className="size-4 text-amber-300" aria-label={t('groupCall.host')} />
        )}
        <span className="truncate">
          {name}
          {local ? ` (${t('groupCall.you')})` : ''}
        </span>
        {!media?.microphoneEnabled && (
          <MicOff className="ml-auto size-4" aria-label={t('groupCall.micOff')} />
        )}
      </div>
      {member.state === 'RECONNECTING' && (
        <span className="absolute top-3 text-xs font-medium text-amber-300 motion-safe:animate-pulse">
          {t('groupCall.reconnecting')}
        </span>
      )}
    </article>
  )
}
