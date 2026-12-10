import { useEffect, useState, type ComponentProps } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CALL_MEDIA, CALL_STATUS } from '@/features/call/constants'
import { useAuth } from '@/features/auth/api'
import { useConversationQuery } from '@/features/conversation/hooks/useConversations'
import { groupCallApi } from '../../api/group-call.api'
import { isGroupCall } from '../../types/group-call.types'
import { useCallController } from '../../hooks/useCallController'
import { DirectCallScreen } from './DirectCallScreen'
import { GroupCallScreen } from './GroupCallScreen'

export function CallScreen(props: NonNullable<ComponentProps<typeof DirectCallScreen>> = {}) {
  if (props.previewCall) return <DirectCallScreen {...props} />
  return <ControlledCallScreen />
}
function ControlledCallScreen() {
  const { user } = useAuth()
  const { t } = useTranslation()
  const { conversationId } = useParams()
  const [params] = useSearchParams()
  const controller = useCallController(user?.id ?? '')
  const conversation = useConversationQuery(conversationId ?? null, Boolean(conversationId))
  const [route, setRoute] = useState<'loading' | 'direct' | 'group' | 'busy' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (controller !== 'owned' || !conversation.data) return
    let valid = true
    const resolve = async () => {
      const requestedId = params.get('callId')
      const active = await groupCallApi.active()
      if (!valid) return
      if (active && active.id !== requestedId) {
        if (active.conversationId !== conversationId || requestedId) {
          setRoute('busy')
          return
        }
        const url = new URL(window.location.href)
        url.searchParams.set('callId', active.id)
        if (isGroupCall(active)) url.searchParams.set('intent', 'resume')
        else
          url.searchParams.set(
            'state',
            active.status === CALL_STATUS.ACCEPTED ? 'active' : 'ringing',
          )
        url.searchParams.set('media', active.media === CALL_MEDIA.VIDEO ? 'video' : 'voice')
        window.location.replace(url.toString())
        return
      }
      if (requestedId) {
        const call = active?.id === requestedId ? active : await groupCallApi.detail(requestedId)
        if (!valid) return
        if (call.conversationId !== conversationId) {
          setRoute('error')
          return
        }
        setRoute(isGroupCall(call) ? 'group' : 'direct')
      } else setRoute(conversation.data!.isGroup ? 'group' : 'direct')
    }
    void resolve().catch(() => {
      if (valid) setRoute('error')
    })
    return () => {
      valid = false
    }
  }, [controller, conversation.data, conversationId, params, retry])
  if (controller === 'owned' && route === 'direct') return <DirectCallScreen />
  if (controller === 'owned' && route === 'group') return <GroupCallScreen />
  const busy = controller === 'busy' || route === 'busy'
  const error = route === 'error' || conversation.isError || controller === 'unsupported'
  return (
    <main
      className="flex h-dvh flex-col items-center justify-center gap-5 bg-[#07120c] p-6 text-center text-white"
      aria-busy={!busy && !error}
    >
      <p role="status">
        {t(
          controller === 'unsupported'
            ? 'groupCall.controllerUnavailable'
            : busy
              ? 'groupCall.busy'
              : error
                ? 'groupCall.unconfirmed'
                : 'groupCall.loading',
        )}
      </p>
      {error && controller !== 'unsupported' && (
        <button
          className="rounded-full bg-white/15 px-5 py-3"
          onClick={() => {
            setRoute('loading')
            setRetry((value) => value + 1)
            void conversation.refetch()
          }}
        >
          {t('groupCall.retry')}
        </button>
      )}
      {(busy || error) && (
        <button className="rounded-full bg-white/15 px-5 py-3" onClick={() => window.close()}>
          {t('groupCall.close')}
        </button>
      )}
    </main>
  )
}
