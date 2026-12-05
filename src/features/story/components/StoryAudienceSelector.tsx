import { useTranslation } from 'react-i18next'
import type { ChatUser } from '@/features/friend/types/friend.types'

export type StoryAudienceMode = 'ALL_FRIENDS' | 'CUSTOM' | 'EXCLUDE'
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
  return (
    <fieldset disabled={disabled} className="space-y-2 border-b border-border p-4 text-sm">
      <legend className="font-semibold">{t('chat.storyAudienceLabel')}</legend>
      <select
        aria-label={t('chat.storyAudienceLabel')}
        value={mode}
        onChange={(event) => onChange(event.target.value as StoryAudienceMode, [])}
        className="w-full rounded-lg border border-border bg-card p-2 text-foreground"
      >
        <option value="ALL_FRIENDS">{t('chat.storyAudienceAll')}</option>
        <option value="CUSTOM">{t('chat.storyAudienceOnly')}</option>
        <option value="EXCLUDE">{t('chat.storyAudienceExcept')}</option>
      </select>
      {mode !== 'ALL_FRIENDS' &&
        (loading ? (
          <p className="text-xs text-muted-foreground">{t('common.loading')}</p>
        ) : error ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 text-xs text-destructive"
          >
            <span>{t('common.errorMessage')}</span>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="shrink-0 font-semibold underline hover:opacity-80"
              >
                {t('common.retry')}
              </button>
            )}
          </div>
        ) : (
          <div className="max-h-40 space-y-1 overflow-y-auto">
            {friends.map((friend) => (
              <label
                key={friend.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg p-1.5 transition-colors hover:bg-muted"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(friend.id)}
                  onChange={(event) =>
                    onChange(
                      mode,
                      event.target.checked
                        ? selected.includes(friend.id)
                          ? selected
                          : [...selected, friend.id]
                        : selected.filter((id) => id !== friend.id),
                    )
                  }
                  className="accent-primary"
                />
                <span className="truncate">{friend.name}</span>
              </label>
            ))}
            {friends.length === 0 && (
              <p className="text-xs text-muted-foreground">{t('chat.storyAudienceNoFriends')}</p>
            )}
          </div>
        ))}
    </fieldset>
  )
}
