import { useTranslation } from 'react-i18next'
import type { MessageReactionItem } from '@/features/messaging/types/message.types'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
} from '@/components/ui/dropdown-menu'

const VISIBLE_REACTION_TYPES = 2

export function MessageReactionChips({
  reactions,
  currentUserId,
  disabled,
  onSelect,
  align = 'end',
}: {
  reactions?: MessageReactionItem[]
  currentUserId?: string
  disabled?: boolean
  onSelect?: (emoji: string) => void
  align?: 'start' | 'end'
}) {
  const { t } = useTranslation()
  if (!reactions?.length) return null

  // The backend orders distinct emoji groups by their newest remaining reaction.
  const groups = new Map<string, { emoji: string; count: number; mine: boolean }>()
  for (const reaction of reactions) {
    const emoji = typeof reaction === 'string' ? reaction : reaction.emoji
    const count = typeof reaction === 'string' ? 1 : reaction.count
    const mine =
      typeof reaction !== 'string' &&
      Boolean(currentUserId && reaction.userIds.includes(currentUserId))
    const previous = groups.get(emoji)
    groups.set(emoji, {
      emoji,
      count: (previous?.count ?? 0) + count,
      mine: Boolean(previous?.mine || mine),
    })
  }
  const all = [...groups.values()]
  const visible = all.slice(0, VISIBLE_REACTION_TYPES)
  const total = all.reduce((sum, reaction) => sum + reaction.count, 0)
  const isMine = all.some((reaction) => reaction.mine)

  return (
    <div
      className="relative z-10 -mt-2.5 h-6 self-stretch select-none"
      role="group"
      aria-label={t('chat.reactions')}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        className={cn(
          'absolute inset-x-1.5 top-0 flex',
          align === 'start' ? 'justify-end-safe' : 'justify-end',
        )}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-label={t('chat.reactionSummary', { count: total })}
              className={cn(
                'flex h-6 shrink-0 cursor-pointer items-center gap-0.5 rounded-full border px-1.5 text-xs shadow-xs outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default',
                isMine
                  ? 'border-primary/80 bg-secondary ring-1 ring-primary/30'
                  : 'border-border/80 bg-card',
              )}
            >
              {visible.map((reaction) => (
                <span key={reaction.emoji} aria-hidden="true">
                  {reaction.emoji}
                </span>
              ))}
              <span
                aria-hidden="true"
                className="ml-0.5 text-[11px] font-medium text-muted-foreground tabular-nums"
              >
                {total}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align={align} side="top" aria-label={t('chat.reactions')}>
            {all.map((reaction) => (
              <DropdownMenuCheckboxItem
                key={reaction.emoji}
                checked={reaction.mine}
                disabled={disabled || !onSelect}
                onSelect={() => onSelect?.(reaction.emoji)}
              >
                <span className="mr-2">{reaction.emoji}</span>
                <span className="ml-auto tabular-nums">{reaction.count}</span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
