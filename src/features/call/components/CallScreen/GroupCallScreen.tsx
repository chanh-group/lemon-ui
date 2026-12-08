import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useAuth } from '@/features/auth/api'
import { useConversationQuery } from '@/features/conversation/hooks/useConversations'
import { ROUTES } from '@/config/constants'
import { useGroupCallSession } from '../../hooks/useGroupCallSession'
import { groupCallPhase } from '../../utils/groupCallState'
import { playConnectedTone, playHangupTone } from '../../utils/callSounds'
import { GroupParticipantTile } from './GroupParticipantTile'
import { GroupCallControls } from './GroupCallControls'
import { formatCallDuration } from './utils'
import type { GroupCallIntent } from '../../types/group-call.types'

export function GroupCallScreen() {
  const { user } = useAuth()
  const { conversationId = '' } = useParams()
  const [params] = useSearchParams()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const conversation = useConversationQuery(conversationId)
  const intent = (
    ['start', 'accept', 'join', 'resume'].includes(params.get('intent') ?? '')
      ? params.get('intent')
      : 'join'
  ) as GroupCallIntent
  const { session, livekit, call, socketReady } = useGroupCallSession(
    user!.id,
    conversationId,
    intent,
    params.get('callId') ?? undefined,
    params.get('media') === 'video' ? 'VIDEO' : 'VOICE',
  )
  const [speakerOn, setSpeakerOn] = useState(true)
  const [now, setNow] = useState(Date.now)
  const clockOffset = call
    ? Date.parse(call.serverTime) - (session.ports.store.receivedAt.get(call.callId) ?? now)
    : 0
  const phase = session.left
    ? 'left'
    : session.error && !session.terminal
      ? 'error'
      : groupCallPhase(call, !socketReady || session.mediaState === 'RECONNECTING')
  const unavailable = Boolean(
    session.metadata.callId && session.ports.store.unavailable.has(session.metadata.callId),
  )
  const terminal = session.terminal
  const unknownIdentities = [...livekit.participants.values()]
    .filter(
      (participant) =>
        !participant.local &&
        !call?.roster.some((member) => member.joinAttemptId === participant.identity),
    )
    .map((participant) => participant.identity)
    .sort()
    .join(',')
  useEffect(() => {
    if (unknownIdentities) void session.reconcile().catch(() => undefined)
  }, [unknownIdentities, session])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (phase === 'active') playConnectedTone()
    if (phase === 'ended' || phase === 'left') playHangupTone()
  }, [phase])
  useEffect(() => {
    if (!call?.ringExpiresAt || call.status !== 'GROUP_INIT') return
    const timer = setTimeout(
      () => {
        void session.reconcile().catch(() => undefined)
      },
      Math.max(0, Date.parse(call.ringExpiresAt) - Date.now() - clockOffset),
    )
    return () => clearTimeout(timer)
  }, [call?.ringExpiresAt, call?.status, clockOffset, session])
  const close = async () => {
    if (!terminal) await session.leave()
    if (session.error) return
    if (window.opener) window.close()
    else navigate(ROUTES.messages)
  }
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void session.leave()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [session])
  const seconds = terminal
    ? (call?.durationSecs ?? 0)
    : call?.answeredAt
      ? Math.max(0, Math.floor((now + clockOffset - Date.parse(call.answeredAt)) / 1000))
      : 0
  const local = call?.myJoinAttemptId ? livekit.participants.get(call.myJoinAttemptId) : undefined
  const members =
    call?.roster.filter(
      (member) =>
        member.state === 'JOINED' ||
        member.state === 'RECONNECTING' ||
        (member.userId === user?.id && member.state === 'ACCEPTED'),
    ) ?? []
  const errorLabel =
    session.error === 'CALL_USER_BUSY' || session.error === 'CONFLICT'
      ? 'groupCall.busy'
      : session.error === 'CALL_HOST_CHANGED'
        ? 'groupCall.hostChanged'
        : 'groupCall.unconfirmed'
  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-[#07120c] text-white">
      <header className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-4">
        <button className="rounded-full bg-white/10 px-4 py-2" onClick={() => void close()}>
          {t('groupCall.close')}
        </button>
        <div className="min-w-0 text-center">
          <p className="text-xs text-emerald-300">{t('groupCall.label')}</p>
          <h1 className="truncate font-bold">
            {conversation.data?.name ?? t('groupCall.fallbackName')}
          </h1>
        </div>
        <p className="text-sm tabular-nums">
          {t('groupCall.joinedCount', { count: call?.joinedCount ?? 0 })}
        </p>
      </header>
      <section className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto mb-5 max-w-5xl text-center" role="status" aria-live="polite">
          <p>{t(unavailable ? 'groupCall.unavailable' : `groupCall.${phase}`)}</p>
          {(call?.answeredAt || terminal) && (
            <p className="mt-1 font-mono text-lg">{formatCallDuration(seconds)}</p>
          )}
          {terminal && call?.endReason && (
            <p className="mt-2 text-sm text-white/65">
              {t(`groupCall.endReason.${call.endReason}`)}
            </p>
          )}
          {session.error && (
            <div role="alert" className="mt-4 rounded-xl bg-amber-500/15 p-3 text-amber-200">
              <p>{t(errorLabel)}</p>
              <button
                className="mt-2 underline"
                disabled={session.pending !== 'none'}
                onClick={() => void session.retry()}
              >
                {t('groupCall.retry')}
              </button>
            </div>
          )}
          {(livekit.micError || livekit.cameraError) && (
            <p className="mt-3 text-sm text-amber-200">{t('groupCall.deviceFallback')}</p>
          )}
          {livekit.audioBlocked && (
            <button
              className="mt-3 rounded-full bg-emerald-500 px-4 py-2"
              onClick={() =>
                void livekit.enableAudio().catch(() => toast.error(t('groupCall.audioBlocked')))
              }
            >
              {t('groupCall.enableAudio')}
            </button>
          )}
        </div>
        {!terminal && !session.left && (
          <div className="mx-auto grid max-w-5xl auto-rows-[minmax(12rem,1fr)] grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {members.map((member) => (
              <GroupParticipantTile
                key={member.joinAttemptId ?? member.userId}
                member={member}
                local={member.userId === user?.id}
                media={
                  member.joinAttemptId ? livekit.participants.get(member.joinAttemptId) : undefined
                }
                speakerOn={speakerOn}
              />
            ))}
          </div>
        )}
        {call && (
          <details
            className="mx-auto mt-6 max-w-5xl rounded-2xl border border-white/10 bg-white/5 p-4"
            open
          >
            <summary className="cursor-pointer font-semibold">{t('groupCall.roster')}</summary>
            <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              {call.roster.map((member) => (
                <li key={member.userId} className="flex justify-between gap-3">
                  <span className="truncate">
                    {member.fullName || member.username}
                    {member.isHost ? ` · ${t('groupCall.host')}` : ''}
                  </span>
                  <span className="shrink-0 text-white/55">
                    {t(`groupCall.state.${member.state}`)}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
      <footer className="border-t border-white/10 bg-black/20 px-4 py-5">
        {terminal || session.left ? (
          <div className="flex justify-center gap-3">
            {!terminal && !unavailable && call?.joinEligibility === 'ALLOWED' && !session.error && (
              <button
                className="rounded-full bg-emerald-600 px-5 py-3 disabled:opacity-40"
                disabled={session.pending !== 'none'}
                onClick={() => void session.joinAgain()}
              >
                {t('groupCall.joinAgain')}
              </button>
            )}
            <button
              className="rounded-full bg-white/10 px-5 py-3"
              disabled={session.pending !== 'none'}
              onClick={() => void close()}
            >
              {t('groupCall.close')}
            </button>
          </div>
        ) : (
          <GroupCallControls
            call={call}
            userId={user!.id}
            pending={session.pending}
            devicePending={livekit.devicePending}
            micOn={local?.microphoneEnabled ?? false}
            cameraOn={local?.cameraEnabled ?? false}
            speakerOn={speakerOn}
            onMic={() => void livekit.toggle('audio')}
            onCamera={() => void livekit.toggle('video')}
            onSpeaker={() => setSpeakerOn((value) => !value)}
            onLeave={() => void session.leave()}
            onEnd={() => void session.end('end')}
            onCancel={() => void session.end('cancel')}
          />
        )}
      </footer>
    </main>
  )
}
