import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CallScreen } from '@/features/call/components/CallScreen/CallScreen'
import { CALL_WINDOW_READY, notifyIncomingCallOpener } from '@/features/call/utils/callWindow'

/** Màn gọi thoại/video đang hoạt động (route /call/:conversationId). */
export function CallPage() {
  const [params] = useSearchParams()
  const incomingCallId = params.get('state') === 'active' ? params.get('callId') : null
  useEffect(() => {
    if (incomingCallId) notifyIncomingCallOpener(CALL_WINDOW_READY, incomingCallId)
  }, [incomingCallId])
  return <CallScreen />
}
