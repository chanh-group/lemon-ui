import { z } from 'zod'
import { GROUP_CALL } from '../constants'

export const groupSessionSchema = z.object({
  userId: z.string(),
  conversationId: z.string(),
  callId: z.uuid().optional(),
  intent: z.enum(['start', 'accept', 'join', 'resume']),
  joinAttemptId: z.uuid().nullable(),
  previousJoinAttemptId: z.uuid().nullable(),
  leaveRequested: z.boolean().default(false),
  endRequested: z.enum(['end', 'cancel']).nullable().default(null),
  startRequested: z.boolean().default(false),
})
export type GroupSessionMetadata = z.infer<typeof groupSessionSchema>
export function readGroupSession(
  key: string = GROUP_CALL.SESSION_KEY,
): GroupSessionMetadata | null {
  try {
    return groupSessionSchema.parse(JSON.parse(sessionStorage.getItem(key) ?? 'null'))
  } catch {
    return null
  }
}
export function writeGroupSession(metadata: GroupSessionMetadata) {
  try {
    sessionStorage.setItem(GROUP_CALL.SESSION_KEY, JSON.stringify(metadata))
  } catch {
    /* Memory session still works. */
  }
  announceGroupSession(metadata)
}
export function announceGroupSession(metadata: GroupSessionMetadata) {
  try {
    window.opener?.postMessage({ type: 'LEMON_GROUP_SESSION', ...metadata }, window.location.origin)
  } catch {
    /* Opener can disappear. */
  }
}
export function clearGroupSession() {
  try {
    sessionStorage.removeItem(GROUP_CALL.SESSION_KEY)
  } catch {
    /* Storage may be disabled. */
  }
}
