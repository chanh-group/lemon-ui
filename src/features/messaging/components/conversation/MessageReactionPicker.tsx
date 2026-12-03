import { SmileIcon as SmileData } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { createIcon } from '@/components/icons/hugeIcon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const SmileIcon = createIcon(SmileData)
const MESSAGE_EMOJIS = ['👍', '❤️', '😆', '😮', '😢', '😡']

export const messageActionButtonClass =
  'grid size-7 shrink-0 place-items-center rounded-full border border-border/80 bg-card text-foreground/80 shadow-sm transition-all hover:bg-muted hover:text-foreground active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink disabled:opacity-40 disabled:shadow-none data-[state=open]:bg-muted data-[state=open]:ring-1 data-[state=open]:ring-border sm:size-8'

export function MessageReactionPicker({
  disabled,
  open,
  onOpenChange,
  onSelect,
}: {
  disabled?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (emoji: string) => void
}) {
  const { t } = useTranslation()
  const label = t('chat.addReaction', 'Thả cảm xúc')

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={messageActionButtonClass}
          aria-label={label}
          title={label}
        >
          <SmileIcon className="size-4" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label={label}
        align="center"
        side="top"
        className="flex items-center gap-1 rounded-full border-border/80 bg-card shadow-lg"
      >
        {MESSAGE_EMOJIS.map((emoji) => (
          <DropdownMenuItem
            key={emoji}
            disabled={disabled}
            onSelect={() => onSelect(emoji)}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full p-0 text-base transition-transform hover:scale-110 sm:text-lg"
          >
            {emoji}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
