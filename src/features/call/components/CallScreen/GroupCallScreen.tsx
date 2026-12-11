import { CALL_MEDIA } from '@/features/call/constants'
import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { ArrowRight, LoaderCircle, RotateCcw, Users, Volume2, X } from 'lucide-react'
import { useAuth } from '@/features/auth/api'
import { useConversationQuery } from '@/features/conversation/hooks/useConversations'
import { ROUTES } from '@/config/constants'
import { cn } from '@/lib/utils'
import { UserAvatar } from '@/components/common/UserAvatar'
import { GROUP_CALL } from '../../constants'
import { useGroupCallSession } from '../../hooks/useGroupCallSession'
import { groupCallPhase } from '../../utils/groupCallState'
import { playConnectedTone, playHangupTone } from '../../utils/callSounds'
import { GroupParticipantTile, GroupParticipantAudio } from './GroupParticipantTile'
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
    params.get('media') === 'video' ? CALL_MEDIA.VIDEO : CALL_MEDIA.VOICE,
  )
  const [speakerOn, setSpeakerOn] = useState(true)
  const [mutedParticipants, setMutedParticipants] = useState<Set<string>>(() => new Set())
  const toggleParticipantAudio = (userId: string) => {
    setMutedParticipants((current) => {
      const next = new Set(current)
      if (next.has(userId)) next.delete(userId)
      else next.add(userId)
      return next
    })
  }
  const [now, setNow] = useState(Date.now)
  const clockOffset = call
    ? Date.parse(call.serverTime) - (session.ports.store.receivedAt.get(call.callId) ?? now)
    : 0
  const terminal = session.terminal
  const waitingForParticipants =
    !terminal &&
    !session.left &&
    (call ? call.status === 'GROUP_INIT' && call.callerId === user?.id : intent === 'start')
  const phase = session.left
    ? 'left'
    : session.error && !session.terminal
      ? 'error'
      : groupCallPhase(
          call,
          !socketReady || session.mediaState === 'RECONNECTING',
          ['start', 'accept', 'join'].includes(session.pending),
          session.mediaReady && !waitingForParticipants,
        )
  const unavailable = Boolean(
    session.metadata.callId && session.ports.store.unavailable.has(session.metadata.callId),
  )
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
  const confirmedLeft = Boolean(
    session.left &&
    call?.myState === 'LEFT' &&
    call.myJoinAttemptId === session.metadata.joinAttemptId,
  )
  const close = async () => {
    if (!session.terminal && !confirmedLeft) {
      await session.leave()
      if (session.error && !session.terminal) return
    }
    if (params.get('popup') === '1' || window.opener || window.history.length <= 1) window.close()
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
    call?.roster
      .filter(
        (member) =>
          member.state === 'JOINED' ||
          member.state === 'RECONNECTING' ||
          (member.userId === user?.id && member.state === 'ACCEPTED'),
      )
      .map((member) =>
        member.userId === user?.id && session.mediaReady
          ? { ...member, state: 'JOINED' as const }
          : member,
      ) ?? []
  const displayedMembers = waitingForParticipants
    ? members.filter((member) => member.userId === user?.id)
    : members
  const visibleMembers = displayedMembers.slice(0, GROUP_CALL.MAX_VISIBLE_PARTICIPANTS)
  const overflowMembers = displayedMembers.slice(GROUP_CALL.MAX_VISIBLE_PARTICIPANTS)
  const offscreenMembers = waitingForParticipants
    ? members.filter((member) => member.userId !== user?.id)
    : overflowMembers
  const showLocalPreview = waitingForParticipants && visibleMembers.length === 0
  const tileCount =
    visibleMembers.length +
    (overflowMembers.length > 0 ? 1 : 0) +
    (waitingForParticipants ? 1 : 0) +
    (showLocalPreview ? 1 : 0)
  const rows = Math.max(1, Math.ceil(tileCount / 2))
  const errorLabel =
    session.error === 'CALL_USER_BUSY' || session.error === 'CONFLICT'
      ? 'groupCall.busy'
      : session.error === 'CALL_HOST_CHANGED'
        ? 'groupCall.hostChanged'
        : 'groupCall.unconfirmed'
  return (
    <main className="relative isolate flex h-dvh flex-col overflow-hidden bg-gradient-to-b from-[#0d2017] via-[#08150f] to-[#050d09] text-white">
      <div
        className="pointer-events-none absolute -top-48 left-1/2 -z-10 size-[36rem] -translate-x-1/2 rounded-full bg-emerald-400/5 blur-3xl"
        aria-hidden="true"
      />
      <header className="flex items-center justify-between gap-4 px-4 pt-5 pb-3 sm:px-6">
        {waitingForParticipants ? (
          <div className="size-11 shrink-0" aria-hidden="true" />
        ) : (
          <button
            type="button"
            aria-label={t('groupCall.close')}
            title={t('groupCall.close')}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border border-white/10 bg-white/5 text-white/65 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white/70"
            onClick={() => void close()}
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        )}
        <div className="min-w-0 flex-1 text-center">
          <p className="text-[10px] font-semibold tracking-[0.2em] text-emerald-200/55 uppercase">
            {t('groupCall.label')}
          </p>
          <h1 className="mt-1 truncate text-base font-semibold tracking-tight sm:text-lg">
            {conversation.data?.name ?? t('groupCall.fallbackName')}
          </h1>
        </div>
        <p
          className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/60 tabular-nums"
          title={t('groupCall.joinedCount', { count: call?.joinedCount ?? 0 })}
          aria-label={t('groupCall.joinedCount', { count: call?.joinedCount ?? 0 })}
        >
          <Users className="size-4" aria-hidden="true" />
          {call?.joinedCount ?? 0}
        </p>
      </header>
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-4 sm:px-5">
        <div className="flex h-full min-h-0 w-full flex-col gap-4">
          <div className="mx-auto w-full max-w-2xl text-center" role="status" aria-live="polite">
            <p
              className={cn(
                'text-sm font-medium',
                phase === 'reconnecting'
                  ? 'text-amber-300 motion-safe:animate-pulse'
                  : 'text-white/55',
              )}
            >
              {t(unavailable ? 'groupCall.unavailable' : `groupCall.${phase}`)}
            </p>
            {(call?.answeredAt || terminal) && (
              <p className="mt-2 font-mono text-lg font-semibold text-white/90 tabular-nums">
                {formatCallDuration(seconds)}
              </p>
            )}
            {terminal && call?.endReason && call.endReason !== 'INSUFFICIENT_PARTICIPANTS' && (
              <p className="mt-2 text-sm text-white/65">
                {t(`groupCall.endReason.${call.endReason}`)}
              </p>
            )}
            {session.error && (
              <div role="alert" className="mt-4 rounded-xl bg-amber-500/15 p-3 text-amber-200">
                <p>{t(errorLabel)}</p>
                <button
                  className="mt-2 inline-flex items-center gap-2 underline underline-offset-4"
                  disabled={session.pending !== 'none'}
                  onClick={() => void session.retry()}
                >
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  {t('groupCall.retry')}
                </button>
              </div>
            )}
            {(livekit.micError || livekit.cameraError) && (
              <p className="mt-3 text-sm text-amber-200">{t('groupCall.deviceFallback')}</p>
            )}
            {livekit.audioBlocked && !waitingForParticipants && (
              <button
                className="mt-3 inline-flex items-center gap-2 rounded-full bg-emerald-500 px-4 py-2"
                onClick={() =>
                  void livekit.enableAudio().catch(() => toast.error(t('groupCall.audioBlocked')))
                }
              >
                <Volume2 className="size-4" aria-hidden="true" />
                {t('groupCall.enableAudio')}
              </button>
            )}
          </div>
          {!terminal && !session.left && (
            <div
              role="group"
              aria-label={t('groupCall.label')}
              className="grid min-h-0 w-full flex-1 grid-cols-2 gap-3 sm:gap-4"
              style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
            >
              {visibleMembers.map((member, index) => (
                <GroupParticipantTile
                  key={member.joinAttemptId ?? member.userId}
                  className={
                    tileCount % 2 === 1 && index === tileCount - 1 ? 'col-span-2' : undefined
                  }
                  member={member}
                  local={member.userId === user?.id}
                  media={
                    member.joinAttemptId
                      ? livekit.participants.get(member.joinAttemptId)
                      : undefined
                  }
                  speakerOn={speakerOn}
                  audioMuted={mutedParticipants.has(member.userId)}
                  onToggleAudio={() => toggleParticipantAudio(member.userId)}
                />
              ))}
              {showLocalPreview && (
                <article
                  aria-label={user?.fullName || user?.username || t('groupCall.you')}
                  className="relative flex h-full min-h-0 items-center justify-center overflow-hidden rounded-3xl border border-white/10 bg-white/5"
                >
                  <UserAvatar
                    size="call-tile"
                    name={user?.fullName || user?.username || t('groupCall.you')}
                    src={user?.avatarUrl}
                  />
                  <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pt-9 pb-3 text-sm">
                    {t('groupCall.you')}
                  </span>
                </article>
              )}
              {waitingForParticipants && (
                <article
                  aria-label={t('groupCall.waitingParticipant')}
                  className="relative flex h-full min-h-0 flex-col items-center justify-center gap-4 overflow-hidden rounded-3xl border border-white/10 bg-white/5"
                >
                  <div className="grid size-20 place-items-center rounded-full border border-white/5 bg-white/[0.035]">
                    <LoaderCircle
                      className="size-9 animate-spin text-emerald-200/60"
                      strokeWidth={1.25}
                      aria-hidden="true"
                    />
                  </div>
                  <p className="text-sm font-medium text-white/55">
                    {t('groupCall.waitingParticipant')}
                  </p>
                </article>
              )}
              {overflowMembers.length > 0 && (
                <article
                  aria-label={t('groupCall.moreParticipants', { count: overflowMembers.length })}
                  className="relative flex min-h-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-3xl border border-white/10 bg-white/[0.035]"
                >
                  <div
                    className="pointer-events-none absolute inset-0 bg-gradient-to-br from-emerald-400/[0.035] to-transparent"
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute inset-0 flex items-center justify-center -space-x-4 opacity-15 blur-[1px]"
                    aria-hidden="true"
                  >
                    {overflowMembers.slice(0, 3).map((member) => (
                      <UserAvatar
                        size={{ base: 40, sm: 48 }}
                        key={member.userId}
                        name={member.fullName || member.username}
                        src={member.avatarUrl}
                        className="ring-2 ring-[#0b1912]"
                      />
                    ))}
                  </div>
                  <span className="relative text-3xl font-medium tracking-tight text-white/45 sm:text-4xl">
                    +{overflowMembers.length}
                  </span>
                  <span className="relative text-[11px] text-white/30">
                    {t('groupCall.moreParticipants', { count: overflowMembers.length })}
                  </span>
                </article>
              )}
            </div>
          )}
          {!terminal &&
            !session.left &&
            offscreenMembers.map(
              (member) =>
                member.userId !== user?.id && (
                  <GroupParticipantAudio
                    key={member.joinAttemptId ?? member.userId}
                    media={
                      member.joinAttemptId
                        ? livekit.participants.get(member.joinAttemptId)
                        : undefined
                    }
                    speakerOn={speakerOn && !mutedParticipants.has(member.userId)}
                  />
                ),
            )}
        </div>
      </section>
      <footer className="px-3 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6">
        <div
          className={cn(
            'mx-auto w-fit max-w-full rounded-[2rem] px-3 py-4 sm:px-5',
            !terminal &&
              !session.left &&
              'border border-white/10 bg-black/25 shadow-[0_20px_60px_-25px_rgba(0,0,0,0.7)] backdrop-blur-xl',
          )}
        >
          {terminal || session.left ? (
            <div className="flex justify-center gap-3">
              {!terminal &&
                !unavailable &&
                call?.joinEligibility === 'ALLOWED' &&
                !session.error && (
                  <button
                    className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-5 py-3 transition hover:bg-emerald-500 disabled:opacity-40"
                    disabled={session.pending !== 'none'}
                    onClick={() => void session.joinAgain()}
                  >
                    <ArrowRight className="size-4" aria-hidden="true" />
                    {t('groupCall.joinAgain')}
                  </button>
                )}
              <button
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-5 py-3 transition hover:bg-white/10"
                disabled={!terminal && !confirmedLeft && session.pending !== 'none'}
                onClick={() => void close()}
              >
                <X className="size-4" aria-hidden="true" />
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
              onSpeaker={() => {
                setSpeakerOn((value) => !value)
                setMutedParticipants(new Set())
              }}
              onLeave={() => void session.leave()}
              onEnd={() => void session.end('end')}
              onCancel={() => void session.end('cancel')}
              waitingForParticipants={waitingForParticipants}
            />
          )}
        </div>
      </footer>
    </main>
  )
}
