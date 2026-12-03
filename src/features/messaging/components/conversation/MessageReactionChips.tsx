import { useTranslation } from 'react-i18next'
import type { MessageReactionItem } from '@/features/messaging/types/message.types'
import { cn } from '@/lib/utils'

export function MessageReactionChips({
  reactions,
  currentUserId,
  disabled,
  onSelect,
}: {
  reactions?: MessageReactionItem[]
  currentUserId?: string
  disabled?: boolean
  onSelect?: (emoji: string) => void
}) {
  const { t } = useTranslation()
  if (!reactions?.length) return null

  return (
    <div
      className="z-10 mr-1.5 -mt-2.5 flex max-w-full flex-wrap justify-end gap-1 self-end select-none"
      role="group"
      aria-label={t('chat.reactions')}
    >
      {reactions.map((reaction, index) => {
        const isString = typeof reaction === 'string'
        const emoji = isString ? reaction : reaction.emoji
        const count = isString ? 1 : reaction.count
        const isMine = Boolean(
          !isString && currentUserId && reaction.userIds.includes(currentUserId),
        )

        return (
          <button
            key={`${emoji}-${index}`}
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              onSelect?.(emoji)
            }}
            disabled={disabled || !onSelect}
            aria-pressed={isMine}
            className={cn(
              'flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-xs shadow-xs transition-all active:scale-95 disabled:cursor-default',
              isMine
                ? 'border-primary/80 bg-secondary font-semibold text-brand-ink ring-1 ring-primary/30'
                : 'border-border/80 bg-card text-foreground hover:bg-muted',
            )}
            title={isMine ? t('chat.removeReaction', 'Bỏ cảm xúc') : emoji}
          >
            <span>{emoji}</span>
            {count > 1 && <span className="text-[11px] font-medium">{count}</span>}
          </button>
        )
      })}
    </div>
  )
}
