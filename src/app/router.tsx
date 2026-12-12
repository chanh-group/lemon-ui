import { createBrowserRouter, Navigate, Outlet, useLocation, useMatch } from 'react-router-dom'
import { lazy, type ReactNode } from 'react'
import { useAuth } from '@/features/auth/api'
import { ROUTES } from '@/config/constants'
import { RouteFallback, RouteSuspense } from '@/components/common/RouteSuspense'
import { CallWindowHost } from '@/features/call/components/CallScreen/CallWindowProvider'
import { CallProvider } from '@/features/call/context/CallContext'
import { IncomingCallModal } from '@/features/call/components/IncomingCallModal'
import { CALL_WINDOW_LOAD_FAILED, notifyIncomingCallOpener } from '@/features/call/utils/callWindow'
import { SidebarPanelProvider } from '@/features/shell/components/SidebarPanelContext'

const LoginPage = lazy(() =>
  import('@/pages/LoginPage').then((module) => ({ default: module.LoginPage })),
)
const RegisterPage = lazy(() =>
  import('@/pages/RegisterPage').then((module) => ({ default: module.RegisterPage })),
)
const ForgotPasswordPage = lazy(() =>
  import('@/pages/ForgotPasswordPage').then((module) => ({ default: module.ForgotPasswordPage })),
)
const DashboardPage = lazy(() =>
  import('@/pages/DashboardPage').then((module) => ({ default: module.DashboardPage })),
)
const CallsPage = lazy(() =>
  import('@/pages/CallsPage').then((module) => ({ default: module.CallsPage })),
)
const CallPage = lazy(() =>
  import('@/pages/CallPage').then((module) => ({ default: module.CallPage })),
)
const NewCallPage = lazy(() =>
  import('@/pages/NewCallPage').then((module) => ({ default: module.NewCallPage })),
)
const NewChatPage = lazy(() =>
  import('@/pages/NewChatPage').then((module) => ({ default: module.NewChatPage })),
)
const SettingsPage = lazy(() =>
  import('@/pages/SettingsPage').then((module) => ({ default: module.SettingsPage })),
)
const StoriesCreatePage = lazy(() =>
  import('@/pages/StoriesCreatePage').then((module) => ({ default: module.StoriesCreatePage })),
)
const StoriesArchivePage = lazy(() =>
  import('@/pages/StoriesArchivePage').then((module) => ({ default: module.StoriesArchivePage })),
)
const NotFoundPage = lazy(() =>
  import('@/pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })),
)

function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'restoring') {
    return <RouteFallback />
  }

  if (status === 'anonymous') {
    return <Navigate to={ROUTES.login} replace state={{ from: location }} />
  }

  return <>{children}</>
}

function RedirectIfAuthed({ children }: { children: ReactNode }) {
  const { status } = useAuth()

  if (status === 'restoring') {
    return <RouteFallback />
  }

  if (status === 'authenticated') {
    return <Navigate to={ROUTES.messages} replace />
  }

  return <>{children}</>
}

/** Keep old state-based entries working while the URL owns the active tab. */
function DashboardRoute() {
  const location = useLocation()
  const legacyTab = (location.state as { tab?: string } | null)?.tab
  if (!useMatch(ROUTES.stories)) {
    if (legacyTab === 'stories') return <Navigate to={ROUTES.stories} replace />
    if (legacyTab === 'calls') return <Navigate to={ROUTES.calls} replace />
  }
  return <DashboardPage />
}

function CallRoute() {
  const location = useLocation()
  const notifyLoadFailure = () => {
    const params = new URLSearchParams(location.search)
    const callId = params.get('callId')
    if (callId && params.get('state') === 'active') {
      notifyIncomingCallOpener(CALL_WINDOW_LOAD_FAILED, callId)
    }
  }
  return (
    <RouteSuspense resetKey={location.key} onError={notifyLoadFailure}>
      <CallPage />
    </RouteSuspense>
  )
}

export const router = createBrowserRouter(
  [
    {
      path: ROUTES.call,
      element: (
        <RequireAuth>
          <CallRoute />
        </RequireAuth>
      ),
    },
    {
      element: <ApplicationLayout />,
      children: [
        {
          path: ROUTES.home,
          element: (
            <RedirectIfAuthed>
              <Navigate to={ROUTES.login} replace />
            </RedirectIfAuthed>
          ),
        },
        {
          path: ROUTES.login,
          element: (
            <RedirectIfAuthed>
              <LoginPage />
            </RedirectIfAuthed>
          ),
        },
        {
          path: ROUTES.register,
          element: (
            <RedirectIfAuthed>
              <RegisterPage />
            </RedirectIfAuthed>
          ),
        },
        {
          path: ROUTES.forgotPassword,
          element: (
            <RedirectIfAuthed>
              <ForgotPasswordPage />
            </RedirectIfAuthed>
          ),
        },
        {
          path: ROUTES.messages,
          element: (
            <RequireAuth>
              <DashboardRoute />
            </RequireAuth>
          ),
        },
        {
          path: ROUTES.conversation,
          element: (
            <RequireAuth>
              <DashboardRoute />
            </RequireAuth>
          ),
        },
        {
          path: ROUTES.stories,
          element: (
            <RequireAuth>
              <DashboardRoute />
            </RequireAuth>
          ),
        },
        {
          path: ROUTES.calls,
          element: (
            <RequireAuth>
              <CallsPage />
            </RequireAuth>
          ),
        },
        {
          path: ROUTES.newCall,
          element: (
            <RequireAuth>
              <NewCallPage />
            </RequireAuth>
          ),
        },

        {
          path: ROUTES.newChat,
          element: (
            <RequireAuth>
              <NewChatPage />
            </RequireAuth>
          ),
        },
        {
          path: ROUTES.storiesCreate,
          element: (
            <RequireAuth>
              <StoriesCreatePage />
            </RequireAuth>
          ),
        },
        {
          path: ROUTES.storiesArchive,
          element: (
            <RequireAuth>
              <StoriesArchivePage />
            </RequireAuth>
          ),
        },
        {
          path: ROUTES.settings,
          element: (
            <RequireAuth>
              <SettingsPage />
            </RequireAuth>
          ),
        },
        // Alias /setting -> /settings
        {
          path: '/setting',
          element: <Navigate to={ROUTES.settings} replace />,
        },
        {
          path: '*',
          element: <NotFoundPage />,
        },
      ],
    },
  ],
  {
    basename: import.meta.env.BASE_URL,
  },
)

function ApplicationLayout() {
  const location = useLocation()
  return (
    <CallProvider>
      <SidebarPanelProvider>
        <RouteSuspense resetKey={location.key}>
          <Outlet />
        </RouteSuspense>
        <CallWindowHost />
        <IncomingCallModal />
      </SidebarPanelProvider>
    </CallProvider>
  )
}
