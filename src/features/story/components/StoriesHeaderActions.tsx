import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { ArchiveIcon, Settings01Icon } from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
import { ROUTES } from '@/config/constants'
import { StorySettingsModal } from './StorySettingsModal'

const Archive = createIcon(ArchiveIcon)
const Settings = createIcon(Settings01Icon)
const actionClass =
  'grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'

export function StoriesHeaderActions() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        aria-label={t('chat.storyArchive')}
        title={t('chat.storyArchive')}
        onClick={() => navigate(ROUTES.storiesArchive)}
        className={actionClass}
      >
        <Archive className="size-5" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label={t('chat.storySettingsTitle')}
        title={t('chat.storySettingsTitle')}
        onClick={() => setSettingsOpen(true)}
        className={actionClass}
      >
        <Settings className="size-5" aria-hidden="true" />
      </button>
      {settingsOpen && <StorySettingsModal open onOpenChange={setSettingsOpen} />}
    </>
  )
}
