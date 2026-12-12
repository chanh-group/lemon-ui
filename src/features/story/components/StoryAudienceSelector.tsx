import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown01Icon } from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import type { ChatUser } from '@/features/friend/types/friend.types'

const ArrowDown = createIcon(ArrowDown01Icon)
export type StoryAudienceMode = 'ALL_FRIENDS' | 'CUSTOM' | 'EXCLUDE'
const audienceOptions: { value: StoryAudienceMode; label: string }[] = [
  { value: 'ALL_FRIENDS', label: 'chat.storyAudienceAll' },
  { value: 'CUSTOM', label: 'chat.storyAudienceOnly' },
  { value: 'EXCLUDE', label: 'chat.storyAudienceExcept' },
]
interface Props {
  mode: StoryAudienceMode
  selected: string[]
  friends: ChatUser[]
  loading: boolean
  error: boolean
  disabled?: boolean
  onRetry?: () => void
  onChange: (mode: StoryAudienceMode, selected: string[]) => void
}

export function StoryAudienceSelector({
  mode,
  selected,
  friends,
  loading,
  error,
  disabled = false,
  onRetry,
  onChange,
}: Props) {
  const { t } = useTranslation()
  const labelId = useId()
  const valueId = useId()
  const activeOption = audienceOptions.find((option) => option.value === mode)!
  return (
    <fieldset disabled={disabled} className="min-w-0 border-b border-border px-4 py-4 text-sm">
      <legend className="sr-only">{t('chat.storyAudienceLabel')}</legend>
      <div className="space-y-3 rounded-2xl border border-border bg-muted/30 p-3">
        <p id={labelId} className="font-semibold leading-5 text-foreground">
          {t('chat.storyAudienceLabel')}
        </p>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              aria-labelledby={`${labelId} ${valueId}`}
              className="h-auto min-h-11 w-full justify-between gap-3 rounded-xl bg-card px-3 py-2.5 text-left font-normal"
            >
              <span id={valueId} className="min-w-0 truncate">
                {t(activeOption.label)}
              </span>
              <ArrowDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-(--radix-dropdown-menu-trigger-width) rounded-xl p-1.5"
          >
            <DropdownMenuRadioGroup
              value={mode}
              onValueChange={(value) => {
                const option = audienceOptions.find((item) => item.value === value)
                if (!disabled && option && option.value !== mode) onChange(option.value, [])
              }}
            >
              {audienceOptions.map((option) => (
                <DropdownMenuRadioItem
                  key={option.value}
                  value={option.value}
                  disabled={disabled}
                  className="min-h-11 cursor-pointer rounded-lg"
                >
                  {t(option.label)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {mode !== 'ALL_FRIENDS' &&
          (loading ? (
            <p role="status" className="text-xs text-muted-foreground">
              {t('common.loading')}
            </p>
          ) : error ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 text-xs text-destructive"
            >
              <span>{t('common.errorMessage')}</span>
              {onRetry && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  onClick={onRetry}
                >
                  {t('common.retry')}
                </Button>
              )}
            </div>
          ) : (
            <div className="max-h-60 space-y-1 overflow-y-auto overscroll-contain">
              {friends.map((friend) => {
                const checked = selected.includes(friend.id)
                return (
                  <label
                    key={friend.id}
                    className={cn(
                      'flex min-h-11 items-center gap-3 rounded-xl border px-2 py-2 transition-colors focus-within:inset-ring-2 focus-within:inset-ring-ring/50',
                      checked
                        ? 'border-border bg-secondary/60'
                        : 'border-transparent hover:bg-muted',
                      disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                    )}
                  >
                    <Checkbox
                      aria-label={friend.name}
                      checked={checked}
                      disabled={disabled}
                      onCheckedChange={(value) => {
                        if (disabled) return
                        onChange(
                          mode,
                          value === true
                            ? checked
                              ? selected
                              : [...selected, friend.id]
                            : selected.filter((id) => id !== friend.id),
                        )
                      }}
                      className="size-5"
                    />
                    <UserAvatar size={32} name={friend.name} src={friend.avatarUrl} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm leading-5 font-medium text-foreground">
                        {friend.name}
                      </span>
                      {friend.username && (
                        <span className="block truncate text-xs text-muted-foreground">
                          @{friend.username}
                        </span>
                      )}
                    </span>
                  </label>
                )
              })}
              {friends.length === 0 && (
                <p className="text-xs text-muted-foreground">{t('chat.storyAudienceNoFriends')}</p>
              )}
            </div>
          ))}
      </div>
    </fieldset>
  )
}
