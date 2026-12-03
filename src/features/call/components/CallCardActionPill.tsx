import { useState } from 'react'
import { Delete02Icon as DeleteData } from '@hugeicons/core-free-icons'
import { EllipsisVertical } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { createIcon } from '@/components/icons/hugeIcon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  MessageReactionPicker,
  messageActionButtonClass,
} from '@/features/messaging/components/conversation/MessageReactionPicker'
import { cn } from '@/lib/utils'

const DeleteIcon = createIcon(DeleteData)

export function CallCardActionPill({
  messageId,
  onReact,
  onDeleteForMe,
  pending,
  revealed,
  align,
  className,
}: {
  messageId: string
  onReact?: (messageId: string, emoji: string) => void
  onDeleteForMe?: (messageId: string) => void
  pending?: boolean
  revealed: boolean
  align: 'start' | 'end'
  className?: string
}) {
  const { t } = useTranslation()
  const [menu, setMenu] = useState<'reaction' | 'more' | null>(null)
  if (!onReact && !onDeleteForMe) return null

  return (
    <div
      className={cn(
        'mt-2 flex shrink-0 items-center gap-1 transition-opacity',
        revealed || menu
          ? 'opacity-100'
          : 'pointer-events-none opacity-0 group-hover/call-card:pointer-events-auto group-hover/call-card:opacity-100 group-focus-within/call-card:pointer-events-auto group-focus-within/call-card:opacity-100',
        className,
      )}
      onClick={(event) => event.stopPropagation()}
    >
      {onReact && (
        <MessageReactionPicker
          open={menu === 'reaction'}
          onOpenChange={(open) => setMenu(open ? 'reaction' : null)}
          disabled={pending}
          onSelect={(emoji) => onReact(messageId, emoji)}
        />
      )}
      {onDeleteForMe && (
        <DropdownMenu open={menu === 'more'} onOpenChange={(open) => setMenu(open ? 'more' : null)}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={pending}
              aria-label={t('chat.moreOptions')}
              title={t('chat.moreOptions')}
              className={messageActionButtonClass}
            >
              <EllipsisVertical className="size-4" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align={align} side="top">
            <DropdownMenuItem
              disabled={pending}
              variant="destructive"
              onSelect={() => onDeleteForMe(messageId)}
            >
              <DeleteIcon className="size-4" aria-hidden="true" />
              {t('chat.deleteForMe')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}
