import {
  CallAddIcon as PhoneCallData,
  Delete02Icon as DeleteData,
  MoreHorizontalIcon as MoreData,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { createIcon } from '@/components/icons/hugeIcon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const PhoneCall = createIcon(PhoneCallData)
const Delete = createIcon(DeleteData)
const More = createIcon(MoreData)

export function CallsHeaderActions({
  onNewCall,
  onClearHistory,
  canClearHistory,
}: {
  onNewCall: () => void
  onClearHistory: () => void
  canClearHistory: boolean
}) {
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
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('chat.moreOptions')}
            title={t('chat.moreOptions')}
            className="grid size-10 place-items-center rounded-xl text-brand-ink transition-colors hover:bg-muted"
          >
            <More className="size-5" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuItem
            variant="destructive"
            disabled={!canClearHistory}
            onSelect={onClearHistory}
          >
            <Delete aria-hidden="true" />
            {t('chat.clearCallHistory')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
