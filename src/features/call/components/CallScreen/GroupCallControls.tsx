import { CALL_MEDIA } from '@/features/call/constants'
import { useTranslation } from 'react-i18next'
import {
  LoaderCircle,
  LogOut,
  Mic,
  MicOff,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { GroupCallSnapshot } from '../../types/group-call.types'
import type { GroupPendingAction } from '../../utils/GroupCallSession'

function GroupControlButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  pressed,
  tone = 'glass',
  pending,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
  tone?: 'glass' | 'leave' | 'end'
  pending?: boolean
}) {
  return (
    <div className="flex w-17 flex-col items-center gap-2 sm:w-20">
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'grid size-13 cursor-pointer place-items-center rounded-full ring-1 transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/70 active:scale-95 disabled:cursor-wait disabled:opacity-35 sm:size-14',
          tone === 'end'
            ? 'bg-red-500 text-white shadow-[0_12px_32px_-12px_rgba(239,68,68,0.65)] ring-red-300/30 hover:bg-red-400'
            : tone === 'leave'
              ? 'bg-red-500/10 text-red-300 ring-red-300/25 hover:bg-red-500/20'
              : pressed
                ? 'bg-white/90 text-slate-950 ring-white/40 hover:bg-white'
                : 'bg-white/10 text-white/85 ring-white/10 hover:bg-white/20 hover:text-white',
        )}
      >
        {pending ? (
          <LoaderCircle className="size-6 animate-spin" aria-hidden="true" />
        ) : (
          <Icon className="size-5.5" strokeWidth={1.8} aria-hidden="true" />
        )}
      </button>
      <span className="max-w-22 text-center text-[10px] leading-3.5 font-medium text-white/55 sm:text-[11px]">
        {label}
      </span>
    </div>
  )
}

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
  waitingForParticipants = false,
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
  waitingForParticipants?: boolean
}) {
  const { t } = useTranslation()
  const busy = pending !== 'none'
  const host = call?.hostUserId === userId
  return (
    <div
      className="flex flex-wrap items-start justify-center gap-x-1 gap-y-4 sm:gap-x-3"
      aria-busy={busy}
    >
      <GroupControlButton
        icon={micOn ? Mic : MicOff}
        label={t(micOn ? 'groupCall.mute' : 'groupCall.unmute')}
        pressed={!micOn}
        disabled={busy || devicePending}
        onClick={onMic}
      />
      {waitingForParticipants ? (
        <GroupControlButton
          icon={PhoneOff}
          label={t(
            pending === 'cancel' || pending === 'leave' ? 'groupCall.ending' : 'groupCall.cancel',
          )}
          tone="end"
          pending={pending === 'cancel' || pending === 'leave'}
          disabled={pending === 'leave' || pending === 'end' || pending === 'cancel'}
          onClick={onCancel}
        />
      ) : (
        <>
          {call?.media === CALL_MEDIA.VIDEO && (
            <GroupControlButton
              icon={cameraOn ? Video : VideoOff}
              label={t(cameraOn ? 'groupCall.cameraOff' : 'groupCall.cameraOn')}
              pressed={!cameraOn}
              disabled={busy || devicePending}
              onClick={onCamera}
            />
          )}
          <GroupControlButton
            icon={speakerOn ? Volume2 : VolumeX}
            label={t(speakerOn ? 'groupCall.speakerOff' : 'groupCall.speakerOn')}
            pressed={!speakerOn}
            onClick={onSpeaker}
          />
          <GroupControlButton
            icon={LogOut}
            label={t(pending === 'leave' ? 'groupCall.leaving' : 'groupCall.leave')}
            tone="leave"
            pending={pending === 'leave'}
            disabled={pending === 'leave' || pending === 'end' || pending === 'cancel'}
            onClick={onLeave}
          />
          {host && (
            <GroupControlButton
              icon={PhoneOff}
              label={t(pending === 'end' ? 'groupCall.ending' : 'groupCall.endEveryone')}
              tone="end"
              pending={pending === 'end'}
              disabled={busy}
              onClick={onEnd}
            />
          )}
          {host && call?.callerId === userId && call.status === 'GROUP_INIT' && (
            <GroupControlButton
              icon={X}
              label={t('groupCall.cancel')}
              pending={pending === 'cancel'}
              disabled={busy}
              onClick={onCancel}
            />
          )}
        </>
      )}
    </div>
  )
}
