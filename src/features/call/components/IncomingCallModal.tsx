import { CALL_MEDIA } from '@/features/call/constants'
import {
  CallEnd01Icon as CallEndData,
  CallIcon as PhoneData,
  Video01Icon as VideoData,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { createIcon } from '@/components/icons/hugeIcon'
import { UserAvatar } from '@/components/common/UserAvatar'
import { useCall } from '../context/CallContext'
import { GroupIncomingCallModal } from './GroupIncomingCallModal'

const CallEnd = createIcon(CallEndData)
const Phone = createIcon(PhoneData)
const Video = createIcon(VideoData)

export function IncomingCallModal() {
  const { t } = useTranslation()
  const { incomingCall, isOpeningIncomingCall, acceptIncomingCall, rejectIncomingCall } = useCall()

  // Tuyệt đối không hiển thị modal cuộc gọi đến nếu đang ở trong màn hình cuộc gọi (/call/...)
  if (typeof window !== 'undefined' && window.location.pathname.includes('/call/')) {
    return null
  }

  if (!incomingCall) return <GroupIncomingCallModal />

  const isVideo = incomingCall.media === CALL_MEDIA.VIDEO
  const callerName =
    incomingCall.caller.fullName || incomingCall.caller.username || t('chat.callUnknownPeer')

  return (
    <aside
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? t('chat.incomingVideoCall') : t('chat.incomingVoiceCall')}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-md animate-fade-in"
        aria-hidden="true"
      />

      {/* Card */}
      <div className="relative z-10 flex w-full max-w-sm flex-col items-center rounded-3xl border border-white/15 bg-[#0b1610]/90 p-6 text-center text-white shadow-[0_24px_70px_-15px_rgba(0,0,0,0.9)] backdrop-blur-xl animate-scale-in">
        <div className="relative mb-5">
          {/* Pulse ring animation */}
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-primary/20 animate-pulse-ring"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-primary/10 animate-pulse-ring"
            style={{ animationDelay: '0.8s' }}
          />

          <UserAvatar
            name={callerName}
            src={incomingCall.caller.avatarUrl}
            className="relative size-24 ring-4 ring-white/15 shadow-2xl"
            fallbackClassName="text-2xl font-bold"
          />
        </div>

        <h3 className="truncate text-xl font-bold tracking-tight text-white">{callerName}</h3>

        <p className="mt-1 text-sm font-medium text-white/70">
          {isVideo ? t('chat.incomingVideoCall') : t('chat.incomingVoiceCall')}
        </p>
        {isOpeningIncomingCall && (
          <p role="status" className="mt-2 text-sm text-white/70">
            {t('chat.callWindowOpening')}
          </p>
        )}

        {/* Action Controls */}
        <div className="mt-8 flex w-full items-center justify-center gap-6">
          {/* Nút Từ chối */}
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={() => void rejectIncomingCall()}
              aria-label={t('chat.callDecline')}
              className="grid size-14 cursor-pointer place-items-center rounded-full bg-red-500 text-white shadow-[0_10px_35px_-8px_rgba(239,68,68,0.85)] ring-1 ring-red-300/40 transition-all hover:bg-red-400 active:scale-95"
            >
              <CallEnd className="size-6" aria-hidden="true" />
            </button>
            <span className="text-[11px] font-medium text-white/60">{t('chat.callDecline')}</span>
          </div>

          {/* Nút Nhận cuộc gọi */}
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              disabled={isOpeningIncomingCall}
              onClick={() => void acceptIncomingCall(isVideo ? CALL_MEDIA.VIDEO : CALL_MEDIA.VOICE)}
              aria-label={isVideo ? t('chat.callAcceptVideo') : t('chat.callAccept')}
              className="grid size-14 cursor-pointer place-items-center rounded-full bg-emerald-500 text-white shadow-[0_10px_35px_-8px_rgba(16,185,129,0.9)] ring-1 ring-emerald-300/40 transition-all hover:bg-emerald-400 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isVideo ? (
                <Video className="size-6" aria-hidden="true" />
              ) : (
                <Phone className="size-6" aria-hidden="true" />
              )}
            </button>
            <span className="text-[11px] font-medium text-white/60">
              {isVideo ? t('chat.callAcceptVideo') : t('chat.callAccept')}
            </span>
          </div>
        </div>
      </div>
    </aside>
  )
}
