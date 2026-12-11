// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { CallScreen } from './CallScreen'
import { CALL_MEDIA, CALL_STATUS } from '@/features/call/constants'
import { groupCallApi } from '../../api/group-call.api'
import { groupSnapshot, ids } from '../../testing/groupFixtures'

const state = vi.hoisted(() => ({
  controller: 'owned',
  conversation: {
    data: { isGroup: false } as { isGroup: boolean } | undefined,
    isError: false,
    refetch: vi.fn(),
  },
}))
vi.mock('@/features/auth/api', () => ({ useAuth: () => ({ user: { id: 'user' } }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../hooks/useCallController', () => ({ useCallController: () => state.controller }))
vi.mock('@/features/conversation/hooks/useConversations', () => ({
  useConversationQuery: () => state.conversation,
}))
vi.mock('../../api/group-call.api', () => ({ groupCallApi: { active: vi.fn(), detail: vi.fn() } }))
vi.mock('./DirectCallScreen', () => ({ DirectCallScreen: () => <p>direct-controller</p> }))
vi.mock('./GroupCallScreen', () => ({ GroupCallScreen: () => <p>group-controller</p> }))
beforeEach(() => {
  vi.clearAllMocks()
  state.controller = 'owned'
  state.conversation.data = { isGroup: false }
  vi.mocked(groupCallApi.active).mockResolvedValue(null)
})
afterEach(cleanup)
function open(query = '') {
  render(
    <MemoryRouter initialEntries={[`/call/${ids.conversation}${query}`]}>
      <Routes>
        <Route path="/call/:conversationId" element={<CallScreen />} />
      </Routes>
    </MemoryRouter>,
  )
}
describe('verified direct/group dispatch', () => {
  it('keeps the legacy direct controller for a direct conversation', async () => {
    open('?state=ringing')
    expect(await screen.findByText('direct-controller')).toBeTruthy()
    expect(screen.queryByText('group-controller')).toBeNull()
  })
  it('never mounts direct setup while group conversation metadata is loading', async () => {
    state.conversation.data = undefined
    open('?intent=start')
    await Promise.resolve()
    expect(screen.queryByText('direct-controller')).toBeNull()
    expect(groupCallApi.active).not.toHaveBeenCalled()
  })
  it('routes group snapshots to the group controller', async () => {
    state.conversation.data = { isGroup: true }
    vi.mocked(groupCallApi.detail).mockResolvedValue(groupSnapshot())
    open(`?callId=${ids.call}&intent=join`)
    expect(await screen.findByText('group-controller')).toBeTruthy()
    expect(screen.queryByText('direct-controller')).toBeNull()
  })
  it('a legacy direct COMPLETED response without kind is never mistaken for group', async () => {
    vi.mocked(groupCallApi.detail).mockResolvedValue({
      id: ids.call,
      conversationId: ids.conversation,
      status: 'COMPLETED',
    } as Awaited<ReturnType<typeof groupCallApi.detail>>)
    open(`?callId=${ids.call}`)
    expect(await screen.findByText('direct-controller')).toBeTruthy()
  })
  it.each([
    [CALL_STATUS.ACCEPTED, CALL_MEDIA.VIDEO, 'active', 'video'],
    [CALL_STATUS.RINGING, CALL_MEDIA.VOICE, 'ringing', 'voice'],
  ] as const)(
    'resumes a verified %s call in the same conversation',
    async (status, media, state, uiMedia) => {
      const replace = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
      vi.mocked(groupCallApi.active).mockResolvedValue({
        id: ids.call,
        conversationId: ids.conversation,
        status,
        media,
      } as Awaited<ReturnType<typeof groupCallApi.active>>)
      open()
      await waitFor(() => expect(replace).toHaveBeenCalled())
      const target = new URL(replace.mock.calls[0][0] as string)
      expect(target.searchParams.get('callId')).toBe(ids.call)
      expect(target.searchParams.get('state')).toBe(state)
      expect(target.searchParams.get('media')).toBe(uiMedia)
    },
  )
  it('blocks both controllers when another window or another call is active', async () => {
    vi.mocked(groupCallApi.active).mockResolvedValue(groupSnapshot({ conversationId: ids.other }))
    open('?state=ringing')
    await waitFor(() => expect(screen.getByText('groupCall.busy')).toBeTruthy())
    expect(screen.queryByText('direct-controller')).toBeNull()
    expect(screen.queryByText('group-controller')).toBeNull()
  })
})
