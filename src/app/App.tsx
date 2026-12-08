import { RouterProvider } from 'react-router-dom'
import { Toaster } from '@/components/ui/sonner'
import { CursorGlow } from '@/components/common/CursorGlow'
import { ThemeProvider } from '@/app/providers/ThemeProvider'
import { LanguageProvider } from '@/app/providers/LanguageProvider'
import { SessionProvider } from '@/app/providers/SessionProvider'
import { CallWindowProvider } from '@/features/call/components/CallScreen/CallWindowProvider'
import { router } from '@/app/router'
import { FriendRequestRealtime } from '@/features/friend/hooks/FriendRequestRealtime'
import { CallProvider } from '@/features/call/context/CallContext'
import { GroupCallProvider } from '@/features/call/context/GroupCallContext'

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <SessionProvider>
          <GroupCallProvider>
            <CallProvider>
              <CallWindowProvider>
                <CursorGlow />
                <FriendRequestRealtime />
                <RouterProvider router={router} />
                <Toaster position="top-center" richColors closeButton />
              </CallWindowProvider>
            </CallProvider>
          </GroupCallProvider>
        </SessionProvider>
      </LanguageProvider>
    </ThemeProvider>
  )
}
