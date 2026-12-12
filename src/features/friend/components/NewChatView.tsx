import { SIDEBAR_PANEL_WIDTH } from '@/features/shell/layout'
import { cn } from '@/lib/utils'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { conversationPath, ROUTES } from '@/config/constants'
import type { NewChatPane } from '@/features/friend/types/friend.types'
import { SideNav } from '@/features/shell/components/SideNav'
import { MainPane } from './MainPane'
import { GroupWizard } from './GroupWizard'
import { RequestsPane } from './RequestsPane'
import { FindUserPane } from './FindUserPane'
import { PaneHeader } from './kit'
import { BrandMark } from '@/components/common/BrandMark'

const PANE_GUIDANCE = {
  main: { title: 'chat.newChatWelcomeTitle', hint: 'chat.newChatWelcomeHint' },
  group: { title: 'chat.newChatActionGroup', hint: 'chat.newChatGroupHint' },
  username: { title: 'chat.newChatByUsername', hint: 'chat.newChatFindHint' },
  email: { title: 'chat.newChatByEmail', hint: 'chat.newChatFindHint' },
  requests: { title: 'chat.friendRequests', hint: 'chat.newChatRequestsHint' },
} satisfies Record<NewChatPane, { title: string; hint: string }>

/** Shell màn "New chat" — máy trạng thái các pane: main → group/username/email/requests. */
export function NewChatView() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [pane, setPane] = useState<NewChatPane>('main')

  const backToMessages = () => navigate(ROUTES.messages)
  const handleGroupDone = (conversationId?: string) =>
    navigate(conversationId ? conversationPath(conversationId) : ROUTES.messages)

  return (
    <main className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
      <SideNav
        active="messages"
        onOpenSettings={() => navigate(ROUTES.settings)}
        mobileBarVisible={false}
        showSidebarIcon
      />

      <aside
        className={cn(
          'flex h-full min-h-0 w-full min-w-0 flex-1 flex-col border-r border-border bg-card',
          SIDEBAR_PANEL_WIDTH,
        )}
        aria-label={t('chat.newChat')}
      >
        {pane === 'main' && (
          <>
            <PaneHeader title={t('chat.newChat')} onBack={backToMessages} />
            <MainPane onOpenPane={setPane} />
          </>
        )}
        {pane === 'group' && (
          <GroupWizard onBack={() => setPane('main')} onDone={handleGroupDone} />
        )}
        {pane === 'requests' && <RequestsPane onBack={() => setPane('main')} />}
        {pane === 'username' && (
          <FindUserPane
            mode="username"
            hint={t('chat.searchByUsernameHint')}
            onBack={() => setPane('main')}
          />
        )}
        {pane === 'email' && (
          <FindUserPane
            mode="email"
            hint={t('chat.searchByEmailHint')}
            onBack={() => setPane('main')}
          />
        )}
      </aside>

      <section
        className="hidden h-full min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-6 p-8 text-center md:flex"
        aria-labelledby="new-chat-guidance-title"
      >
        <span className="grid size-24 place-items-center rounded-[2rem] bg-primary/10 ring-1 ring-primary/10">
          <BrandMark className="size-16" animated={false} />
        </span>
        <div className="max-w-sm">
          <h2 id="new-chat-guidance-title" className="text-xl font-semibold tracking-tight">
            {t(PANE_GUIDANCE[pane].title)}
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            {t(PANE_GUIDANCE[pane].hint)}
          </p>
        </div>
      </section>
    </main>
  )
}
