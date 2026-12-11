// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { SettingsView } from './SettingsView'

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
vi.mock('@/features/auth/api', () => ({
  useAuth: () => ({ user: { fullName: 'An Tran', email: 'test@example.test', avatarUrl: null } }),
}))
vi.mock('@/features/auth/hooks/useAuth', () => ({ useLogout: () => ({ mutate: vi.fn() }) }))
vi.mock('@/features/conversation/hooks/useConversations', () => ({
  useConversationsQuery: () => ({ data: [] }),
}))
vi.mock('./ProfileSettings', () => ({
  ProfileSettings: () => <input aria-label="profile-draft" defaultValue="draft" />,
}))
vi.mock('./AppearanceSettings', () => ({ AppearanceSettings: () => <p>appearance-content</p> }))
vi.mock('./ChangePasswordSettings', () => ({
  ChangePasswordSettings: () => <p>security-content</p>,
}))
vi.mock('./NotificationsSettings', () => ({
  NotificationsSettings: () => <p>notifications-content</p>,
}))
afterEach(cleanup)

it('keeps a decorative rail icon without a dead toggle button and preserves settings navigation', () => {
  const { container } = render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes>
        <Route path="/settings" element={<SettingsView />} />
        <Route path="/messages" element={<p>messages-page</p>} />
      </Routes>
    </MemoryRouter>,
  )
  const rail = container.querySelector('.chat-sidenav')!
  expect(rail.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
  expect(rail.firstElementChild?.querySelector('svg')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'chat.toggleSidebar' })).toBeNull()
  fireEvent.change(screen.getByRole('textbox', { name: 'profile-draft' }), {
    target: { value: 'edited' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'chat.backToSettings' }))
  expect((screen.getByRole('textbox', { name: 'profile-draft' }) as HTMLInputElement).value).toBe(
    'edited',
  )
  fireEvent.click(screen.getByRole('button', { name: 'chat.profileSecurity' }))
  expect(screen.getByText('security-content')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'chat.backToMessages' }))
  expect(screen.getByText('messages-page')).toBeTruthy()
})
