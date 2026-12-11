import type { CallMedia } from '@/features/call/types/call.types'
import { CALL_MEDIA } from '@/features/call/constants'
import { getChatSocket, isChatSocketReady } from '@/lib/socket'
import { SUBSCRIBE_EVENTS } from '@/domain/realtime/constants'
import { ApiError, isUncertainApiError } from '@/infrastructure/api/errors'
import { callApi } from '../api/call.api'
import { groupCallApi, keepaliveGroupLeave } from '../api/group-call.api'
import { GROUP_CALL } from '../constants'
import {
  callMediaStateAckSchema,
  isGroupCall,
  isParticipating,
  type GroupCallSnapshot,
  type GroupCallIntent,
  type GroupMediaState,
  type CallSyncResponse,
} from '../types/group-call.types'
import { readGroupSession, writeGroupSession, type GroupSessionMetadata } from './groupSession'
import { GroupCallState } from './groupCallState'
import { generateUUID } from '@/lib/utils'

// Start rejects these during request checks or before its creation transaction commits.
// Unknown errors must keep the persisted guard until the outcome can be reconciled.
const START_REJECTED_BEFORE_CREATE = new Set([
  'CALL_USER_BUSY',
  'CONFLICT',
  'CONVERSATION_NOT_FOUND',
  'NOT_PARTICIPANT',
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'INVALID_SESSION',
  'FORBIDDEN',
  'VALIDATION_ERROR',
  'TOO_MANY_REQUESTS',
])

interface SessionPorts {
  store: GroupCallState
  sync: () => Promise<CallSyncResponse>
  invalidate: () => void
  connect: (url: string, token: string, media: CallMedia) => Promise<void>
  disconnect: () => void
}
export type GroupPendingAction = 'none' | 'start' | 'accept' | 'join' | 'leave' | 'end' | 'cancel'
export class GroupCallSession {
  metadata: GroupSessionMetadata
  generation = 0
  pending: GroupPendingAction = 'none'
  error: string | null = null
  left = false
  alive = true
  mediaState: GroupMediaState = 'DISCONNECTED'
  sdkObserved = false
  acknowledgedState: GroupMediaState | null = null
  reporting = false
  private socketGeneration = 0
  revision = 0
  listeners = new Set<() => void>()
  started = false
  private unsubscribe: (() => void) | null = null
  private ending: Promise<void> | null = null
  readonly userId: string
  readonly conversationId: string
  readonly media: CallMedia
  readonly ports: SessionPorts
  constructor(
    userId: string,
    conversationId: string,
    intent: GroupCallIntent,
    callId: string | undefined,
    media: CallMedia,
    ports: SessionPorts,
  ) {
    this.userId = userId
    this.conversationId = conversationId
    this.media = media
    this.ports = ports
    const saved = readGroupSession()
    this.metadata =
      saved?.userId === userId &&
      saved.conversationId === conversationId &&
      (!callId || saved.callId === callId)
        ? saved
        : {
            userId,
            conversationId,
            intent,
            callId,
            joinAttemptId: null,
            previousJoinAttemptId: null,
            leaveRequested: false,
            endRequested: null,
            startRequested: false,
          }
    if (callId) ports.store.track(callId)
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  getRevision = () => this.revision
  notify() {
    this.revision++
    this.listeners.forEach((listener) => listener())
  }
  stopMedia() {
    this.sdkObserved = false
    this.mediaState = 'DISCONNECTED'
    this.acknowledgedState = null
    this.ports.disconnect()
  }
  save() {
    writeGroupSession(this.metadata)
  }
  get call() {
    return this.metadata.callId ? this.ports.store.calls.get(this.metadata.callId) : undefined
  }
  get terminal() {
    return Boolean(
      this.metadata.callId &&
      (this.ports.store.terminal.has(this.metadata.callId) ||
        this.ports.store.unavailable.has(this.metadata.callId)),
    )
  }
  get mediaReady() {
    const attempt = this.metadata.joinAttemptId
    return Boolean(
      attempt &&
      this.current(this.generation, attempt) &&
      !this.error &&
      !this.metadata.leaveRequested &&
      this.sdkObserved &&
      this.mediaState === 'CONNECTED' &&
      this.call &&
      isParticipating(this.call) &&
      this.call.myJoinAttemptId === attempt,
    )
  }
  current(epoch: number, attempt?: string | null) {
    return (
      this.alive &&
      epoch === this.generation &&
      !this.left &&
      !this.metadata.endRequested &&
      !this.terminal &&
      (!attempt ||
        (this.metadata.joinAttemptId === attempt && !this.ports.store.stoppedAttempts.has(attempt)))
    )
  }
  attach() {
    this.alive = true
    this.unsubscribe = this.ports.store.subscribe(() => {
      const attempt = this.metadata.joinAttemptId
      const stopped = attempt && this.ports.store.stoppedAttempts.has(attempt)
      const call = this.call
      const selfLeft =
        call &&
        Boolean(attempt) &&
        attempt === call.myJoinAttemptId &&
        !isParticipating(call) &&
        call.myState !== 'INVITED'
      if (this.terminal || stopped || selfLeft) {
        this.generation++
        this.stopMedia()
        this.left = !this.terminal
        this.pending = 'none'
      }
      this.notify()
    })
  }
  dispose() {
    this.alive = false
    this.generation++
    this.unsubscribe?.()
    this.unsubscribe = null
    this.stopMedia()
  }
  setCall(call: GroupCallSnapshot) {
    this.metadata.callId = call.callId
    const url = new URL(window.location.href)
    url.searchParams.set('callId', call.callId)
    url.searchParams.set('intent', 'resume')
    url.searchParams.set('media', call.media === CALL_MEDIA.VIDEO ? 'video' : 'voice')
    window.history.replaceState(window.history.state, '', url)
    this.ports.invalidate()
    return this.ports.store.apply(call)
  }
  async reconcile() {
    return this.ports.sync()
  }
  async reconcileMutationOutcome() {
    // A timed-out mutation may have committed after an existing read began.
    this.ports.invalidate()
    return this.reconcile()
  }
  async findStarted(result: CallSyncResponse) {
    if (isGroupCall(result.activeCall) && result.activeCall.conversationId === this.conversationId)
      return result.activeCall
    const known = [...result.calls, ...result.invitations].find(
      (call) => call.conversationId === this.conversationId && call.status !== 'COMPLETED',
    )
    if (known) return known
    const history = await callApi.listCalls({ conversationId: this.conversationId, limit: 20 })
    const open = history.items.find((call) => isGroupCall(call) && call.status !== 'COMPLETED')
    return open && isGroupCall(open) ? groupCallApi.snapshot(open.callId) : undefined
  }
  async boot() {
    if (this.started || !this.alive) return
    this.started = true
    if (this.metadata.endRequested) {
      // Reload must retry the outstanding end intent, never resume media or Start again.
      try {
        if (!this.metadata.callId && this.metadata.startRequested) {
          const call = await this.findStarted(await this.reconcileMutationOutcome())
          if (!call) throw new Error('CALL_STATE_UNCONFIRMED')
          this.metadata.callId = call.callId
          this.save()
        }
        await this.end(this.metadata.endRequested)
      } catch {
        this.error = 'CALL_STATE_UNCONFIRMED'
        this.pending = 'none'
        this.notify()
      }
      return
    }
    const epoch = ++this.generation
    this.pending =
      this.metadata.intent === 'start'
        ? 'start'
        : this.metadata.intent === 'accept'
          ? 'accept'
          : 'join'
    this.error = null
    this.notify()
    try {
      let call: GroupCallSnapshot | undefined
      if (this.metadata.callId) {
        // Accept/Join already identifies the call. Read that viewer snapshot directly;
        // global invitation/history reconciliation must not gate joining this room.
        call = await groupCallApi.snapshot(this.metadata.callId)
      } else {
        const result = await this.reconcile()
        if (!this.current(epoch)) return
        if (result.activeCall) {
          if (
            !isGroupCall(result.activeCall) ||
            result.activeCall.conversationId !== this.conversationId
          )
            throw new Error('CALL_USER_BUSY')
          this.metadata.callId = result.activeCall.callId
          call = result.activeCall
        } else call = await this.findStarted(result)
      }
      let createdHere = false
      if (!this.current(epoch)) return
      if (!call) {
        if (this.metadata.intent !== 'start' || this.metadata.startRequested)
          throw new Error('CALL_STATE_UNCONFIRMED')
        this.metadata.startRequested = true
        this.save()
        this.ports.invalidate()
        try {
          call = await groupCallApi.start(this.conversationId, this.media)
          createdHere = true
        } catch (error) {
          if (error instanceof ApiError && !isUncertainApiError(error)) {
            if (START_REJECTED_BEFORE_CREATE.has(error.code)) {
              this.metadata.startRequested = false
              this.save()
            }
            throw error
          }
          const reconciled = await this.reconcileMutationOutcome()
          call = await this.findStarted(reconciled)
          if (!call) throw error
          createdHere = true
        }
      }
      // A new document/device must not connect the same LiveKit identity as another controller.
      // Only this operation's Start response or persisted metadata from this document permits Resume.
      if (
        isParticipating(call) &&
        !createdHere &&
        this.metadata.joinAttemptId !== call.myJoinAttemptId
      ) {
        throw new Error('CONFLICT')
      }
      // Record IDs even if close/end happened while Start was pending, for precise cleanup.
      this.metadata.callId = call.callId
      if (call.myJoinAttemptId && isParticipating(call))
        this.metadata.joinAttemptId = call.myJoinAttemptId
      this.save()
      if (!this.current(epoch)) {
        await this.cleanupLate(call)
        return
      }
      this.setCall(call)
      if (!this.current(epoch)) return
      if (call.status === 'COMPLETED') return
      if (this.metadata.leaveRequested) {
        await this.leave()
        return
      }
      if (!isParticipating(call)) {
        if (call.joinEligibility !== 'ALLOWED') throw new Error(call.joinEligibility)
        if (this.metadata.intent === 'resume') {
          this.left = true
          return
        }
        const body = {
          joinAttemptId: this.metadata.joinAttemptId ?? generateUUID(),
          previousJoinAttemptId: this.metadata.joinAttemptId
            ? this.metadata.previousJoinAttemptId
            : call.myJoinAttemptId,
        }
        this.metadata.joinAttemptId = body.joinAttemptId
        this.metadata.previousJoinAttemptId = body.previousJoinAttemptId
        this.save()
        try {
          const joined = await (
            this.metadata.intent === 'accept' ? groupCallApi.accept : groupCallApi.join
          )(call.callId, body)
          call = joined.call
          if (!this.current(epoch, body.joinAttemptId)) {
            await this.cleanupLate(call)
            return
          }
          this.setCall(call)
          await this.connect(call, epoch, joined.livekit)
        } catch (error) {
          if (!this.current(epoch, body.joinAttemptId)) return
          await this.reconcileMutationOutcome()
          const fresh = this.call
          if (!fresh || fresh.myJoinAttemptId !== body.joinAttemptId || !isParticipating(fresh))
            throw error
          await this.connect(fresh, epoch)
        }
      } else {
        this.metadata.joinAttemptId = call.myJoinAttemptId
        this.save()
        await this.connect(call, epoch)
      }
    } catch (error) {
      if (this.current(epoch))
        this.error =
          error instanceof ApiError
            ? error.code
            : error instanceof Error
              ? error.message
              : 'CALL_STATE_UNCONFIRMED'
      else if (
        this.metadata.endRequested &&
        !this.metadata.callId &&
        !this.terminal &&
        !this.left
      ) {
        // Start may have committed without returning its ID. Keep the end intent for Retry.
        this.error = 'CALL_STATE_UNCONFIRMED'
        this.pending = 'none'
        this.notify()
      }
    } finally {
      if (this.alive && epoch === this.generation) {
        this.pending = 'none'
        this.notify()
      }
    }
  }
  async connect(
    call: GroupCallSnapshot,
    epoch: number,
    credentials?: { serverUrl: string; token: string },
  ) {
    const attempt = this.metadata.joinAttemptId
    if (!attempt || !this.current(epoch, attempt)) return
    let details = credentials
    for (let read = 0; !details && read < GROUP_CALL.SYNC_MAX_READS; read++) {
      try {
        details = await groupCallApi.token(call.callId, attempt)
      } catch (error) {
        if (
          !(error instanceof ApiError) ||
          error.code !== 'CONFLICT' ||
          read + 1 === GROUP_CALL.SYNC_MAX_READS
        )
          throw error
        await this.reconcile()
        if (!this.current(epoch, attempt)) return
        await new Promise((resolve) => setTimeout(resolve, GROUP_CALL.RETRY_DELAY_MS))
      }
    }
    if (!details || !this.current(epoch, attempt)) return
    await this.ports.connect(details.serverUrl, details.token, call.media)
  }
  async cleanupLate(call: GroupCallSnapshot) {
    if (this.metadata.endRequested) {
      if (!this.terminal) await this.finishEnd()
      return
    }
    if (this.metadata.leaveRequested && call.myJoinAttemptId && isParticipating(call)) {
      keepaliveGroupLeave(call.callId, call.myJoinAttemptId)
      try {
        await groupCallApi.leave(call.callId, {
          joinAttemptId: call.myJoinAttemptId,
          reason: 'WINDOW_CLOSED',
        })
      } catch {
        /* BE disconnect deadline remains authoritative. */
      }
    }
  }
  async leave(reason: 'USER_LEAVE' | 'WINDOW_CLOSED' = 'USER_LEAVE') {
    if (this.pending === 'leave' || this.terminal) return
    if (
      reason === 'USER_LEAVE' &&
      ((this.call?.status === 'GROUP_INIT' && this.call.hostUserId === this.userId) ||
        (!this.call && this.metadata.intent === 'start'))
    ) {
      await this.end('cancel')
      return
    }
    this.left = true
    this.generation++
    this.metadata.leaveRequested = true
    this.save()
    this.stopMedia()
    this.pending = 'leave'
    this.error = null
    this.notify()
    const { callId, joinAttemptId } = this.metadata
    try {
      if (!callId || !joinAttemptId) return
      this.ports.invalidate()
      try {
        this.ports.store.apply(await groupCallApi.leave(callId, { joinAttemptId, reason }))
      } catch {
        await this.reconcileMutationOutcome()
        const call = this.call
        if (
          !this.terminal &&
          (!call || (isParticipating(call) && call.myJoinAttemptId === joinAttemptId))
        )
          throw new Error('CALL_STATE_UNCONFIRMED')
      }
    } catch {
      this.error = 'CALL_STATE_UNCONFIRMED'
    } finally {
      this.pending = 'none'
      this.notify()
    }
  }
  async end(action: 'end' | 'cancel') {
    if (this.terminal || this.ending) return
    this.metadata.endRequested = action
    this.save()
    this.generation++
    this.stopMedia()
    this.pending = action
    this.error = null
    this.notify()
    if (this.metadata.callId) await this.finishEnd()
    else if (!this.metadata.startRequested) {
      // No Start was sent. The invalidated boot cannot create a call afterwards.
      this.left = true
      this.pending = 'none'
      this.notify()
    }
    // If Start is in flight, cleanupLate will end its exact call when the ID arrives.
  }
  private finishEnd() {
    if (this.ending) return this.ending
    this.ending = this.requestEnd().finally(() => {
      this.ending = null
    })
    return this.ending
  }
  private async requestEnd() {
    const callId = this.metadata.callId
    if (!callId || this.terminal) return
    this.ports.invalidate()
    try {
      // /cancel rejects GROUP_ACTIVE. /end atomically handles both INIT and ACTIVE,
      // preserving the user's intent when a recipient connects just before this write.
      this.setCall(await groupCallApi.end(callId, 'end'))
      if (!this.terminal) this.error = 'CALL_STATE_UNCONFIRMED'
    } catch (error) {
      try {
        this.setCall(await groupCallApi.snapshot(callId))
      } catch {
        /* Shown below as unconfirmed. */
      }
      if (!this.terminal)
        this.error =
          error instanceof ApiError && error.status === 403
            ? 'CALL_HOST_CHANGED'
            : 'CALL_STATE_UNCONFIRMED'
    } finally {
      this.pending = 'none'
      this.notify()
    }
  }
  sdkState(state: GroupMediaState) {
    if (this.left || this.terminal || !this.alive || this.metadata.endRequested) return
    this.sdkObserved = true
    this.mediaState = state
    this.notify()
    void this.report()
  }
  socketDisconnected() {
    // Pending ACKs belong to the old controlling socket. Keep the SDK/attempt alive.
    this.socketGeneration++
    this.reporting = false
    this.acknowledgedState = null
    this.notify()
  }
  async ready() {
    if (!this.alive || this.left || this.terminal || this.metadata.endRequested) return
    const epoch = this.generation
    const socketEpoch = this.socketGeneration
    const currentRecovery = () =>
      this.current(epoch) && socketEpoch === this.socketGeneration && isChatSocketReady()
    this.acknowledgedState = null
    try {
      // Rebind the same attempt before slow global reads can consume the 15s grace.
      if (this.call && isParticipating(this.call) && this.sdkObserved) await this.report()
      if (!currentRecovery()) return
      await this.reconcile()
      if (!currentRecovery()) return
      if (this.call && isParticipating(this.call)) await this.report()
    } catch {
      if (!currentRecovery()) return
      // A global recovery read must not overwrite a connected local transport.
      // The media report still confirms or rejects this attempt in the background.
      if (this.mediaReady) {
        await this.report()
        return
      }
      this.error = 'CALL_STATE_UNCONFIRMED'
      this.notify()
    }
  }
  async report() {
    if (
      this.reporting ||
      !this.sdkObserved ||
      !isChatSocketReady() ||
      !this.call ||
      !isParticipating(this.call)
    )
      return
    this.reporting = true
    const epoch = this.generation
    const socketEpoch = this.socketGeneration
    const attempt = this.metadata.joinAttemptId
    const currentReport = () =>
      this.current(epoch, attempt) && socketEpoch === this.socketGeneration && isChatSocketReady()
    try {
      for (let retry = 0; retry < GROUP_CALL.SYNC_MAX_READS && currentReport(); retry++) {
        const state = this.mediaState
        if (state === this.acknowledgedState || !attempt || !this.metadata.callId) break
        try {
          const raw = await new Promise<unknown>((resolve, reject) => {
            getChatSocket()
              .timeout(GROUP_CALL.ACK_TIMEOUT_MS)
              .emit(
                SUBSCRIBE_EVENTS.CALL_MEDIA_STATE,
                { callId: this.metadata.callId, joinAttemptId: attempt, connectionState: state },
                (error: Error | null, response: unknown) =>
                  error ? reject(error) : resolve(response),
              )
          })
          if (!currentReport()) return
          const ack = callMediaStateAckSchema.parse(raw)
          if (!ack.ok) throw new ApiError(ack.error.code, 0, ack.error.message)
          if (
            ack.data.call.callId !== this.metadata.callId ||
            ack.data.call.conversationId !== this.conversationId ||
            ack.data.call.myJoinAttemptId !== attempt
          )
            throw new ApiError('CONFLICT', 409, 'Mismatched media acknowledgement')
          this.ports.invalidate()
          this.ports.store.apply(ack.data.call)
          this.acknowledgedState = state
          if (this.mediaState === state) break
        } catch (error) {
          if (!currentReport()) return
          if (
            error instanceof ApiError &&
            [
              'CONFLICT',
              'UNAUTHORIZED',
              'CALL_INVALID_STATE',
              'NOT_PARTICIPANT',
              'CALL_UNAUTHORIZED_PARTICIPANT',
            ].includes(error.code)
          ) {
            this.stopMedia()
            throw error
          }
          await this.reconcileMutationOutcome()
          if (!currentReport()) return
          if (
            state === 'CONNECTED' &&
            this.call?.myState === 'JOINED' &&
            this.call.myJoinAttemptId === attempt
          ) {
            this.acknowledgedState = state
            if (this.mediaState === state) break
            continue
          }
          if (retry + 1 === GROUP_CALL.SYNC_MAX_READS) throw error
        }
      }
    } catch (error) {
      if (currentReport()) {
        this.error = error instanceof ApiError ? error.code : 'CALL_STATE_UNCONFIRMED'
        this.stopMedia()
      }
    } finally {
      // An old ACK must not release the new socket's in-flight report.
      if (socketEpoch === this.socketGeneration) {
        this.reporting = false
        this.notify()
        if (
          this.current(epoch, attempt) &&
          this.sdkObserved &&
          !this.error &&
          this.acknowledgedState !== this.mediaState &&
          isChatSocketReady()
        ) {
          queueMicrotask(() => {
            void this.report()
          })
        }
      }
    }
  }
  async retry() {
    if (this.pending !== 'none') return
    if (this.metadata.endRequested) {
      this.started = false
      await this.boot()
      return
    }
    if (this.metadata.leaveRequested) {
      await this.leave()
      return
    }
    if (this.sdkObserved && this.mediaState === 'CONNECTED') {
      try {
        await this.reconcile()
        this.error = null
      } catch {
        this.error = 'CALL_STATE_UNCONFIRMED'
      }
      this.notify()
      return
    }
    this.started = false
    this.error = null
    this.left = false
    await this.boot()
  }
  async joinAgain() {
    if (this.pending !== 'none' || this.terminal) return
    this.metadata = {
      ...this.metadata,
      intent: 'join',
      joinAttemptId: null,
      previousJoinAttemptId: null,
      leaveRequested: false,
      endRequested: null,
    }
    this.started = false
    this.left = false
    this.error = null
    this.save()
    await this.boot()
  }
}
