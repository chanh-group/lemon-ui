import { CallAddIcon as PhoneCallData } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { createIcon } from '@/components/icons/hugeIcon'

const PhoneCall = createIcon(PhoneCallData)

export function CallsHeaderActions({ onNewCall }: { onNewCall: () => void }) {
  const { t } = useTranslation()

  return (
    <div className="flex items-center gap-0.5">
      <button
        type="button"
        aria-label={t('chat.newCall')}
        title={t('chat.newCall')}
        onClick={onNewCall}
        className="grid size-10 place-items-center rounded-xl text-brand-ink transition-colors hover:bg-muted"
      >
        <PhoneCall className="size-5" aria-hidden="true" />
      </button>
    </div>
  )
}
