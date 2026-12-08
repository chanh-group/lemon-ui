import { useTranslation } from 'react-i18next'
import { Mic, MicOff, Video, VideoOff, Volume2, VolumeX } from 'lucide-react'
import type { GroupCallSnapshot } from '../../types/group-call.types'
import type { GroupPendingAction } from '../../utils/GroupCallSession'

export function GroupCallControls({
  call,
  userId,
  pending,
  devicePending,
  micOn,
  cameraOn,
  speakerOn,
  onMic,
  onCamera,
  onSpeaker,
  onLeave,
  onEnd,
  onCancel,
}: {
  call?: GroupCallSnapshot
  userId: string
  pending: GroupPendingAction
  devicePending: boolean
  micOn: boolean
  cameraOn: boolean
  speakerOn: boolean
  onMic: () => void
  onCamera: () => void
  onSpeaker: () => void
  onLeave: () => void
  onEnd: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const busy = pending !== 'none'
  const host = call?.hostUserId === userId
  const button =
    'flex min-h-12 items-center justify-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 text-sm font-semibold hover:bg-white/20 disabled:cursor-wait disabled:opacity-40'
  return (
    <div className="flex flex-wrap justify-center gap-3" aria-busy={busy}>
      <button
        className={button}
        disabled={busy || devicePending}
        onClick={onMic}
        aria-label={t(micOn ? 'groupCall.mute' : 'groupCall.unmute')}
      >
        {micOn ? <Mic className="size-5" /> : <MicOff className="size-5" />}
      </button>
      {call?.media === 'VIDEO' && (
        <button
          className={button}
          disabled={busy || devicePending}
          onClick={onCamera}
          aria-label={t(cameraOn ? 'groupCall.cameraOff' : 'groupCall.cameraOn')}
        >
          {cameraOn ? <Video className="size-5" /> : <VideoOff className="size-5" />}
        </button>
      )}
      <button
        className={button}
        onClick={onSpeaker}
        aria-label={t(speakerOn ? 'groupCall.speakerOff' : 'groupCall.speakerOn')}
      >
        {speakerOn ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
      </button>
      <button
        className={`${button} bg-red-500/80`}
        disabled={pending === 'leave' || pending === 'end' || pending === 'cancel'}
        onClick={onLeave}
      >
        {t(pending === 'leave' ? 'groupCall.leaving' : 'groupCall.leave')}
      </button>
      {host && (
        <button className={`${button} text-red-200`} disabled={busy} onClick={onEnd}>
          {t(pending === 'end' ? 'groupCall.ending' : 'groupCall.endEveryone')}
        </button>
      )}
      {host && call?.callerId === userId && call.status === 'GROUP_INIT' && (
        <button className={button} disabled={busy} onClick={onCancel}>
          {t('groupCall.cancel')}
        </button>
      )}
    </div>
  )
}
