import type { ReactNode } from 'react'
import { UserAvatar } from '@/components/common/UserAvatar'

export const STORY_IDENTITY_ROW = 'flex w-full min-w-0 items-center gap-3 px-3 py-2.5 text-left'

interface StoryIdentityProps {
  name: string
  avatarUrl?: string | null
  title: ReactNode
  subtitle: ReactNode
  avatarAction?: { label: string; disabled?: boolean; onClick: () => void }
}

/** Shared account presentation for the Stories feed and story editor sidebar. */
export function StoryIdentity({
  name,
  avatarUrl,
  title,
  subtitle,
  avatarAction,
}: StoryIdentityProps) {
  const avatar = <UserAvatar size={44} name={name} src={avatarUrl} />
  return (
    <>
      {avatarAction ? (
        <button
          type="button"
          aria-label={avatarAction.label}
          disabled={avatarAction.disabled}
          onClick={avatarAction.onClick}
          className="shrink-0 rounded-full disabled:cursor-default"
        >
          {avatar}
        </button>
      ) : (
        avatar
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-sm leading-5 font-bold text-foreground">
          {title}
        </span>
        <span className="mt-0.5 block truncate text-xs leading-4 text-muted-foreground">
          {subtitle}
        </span>
      </span>
    </>
  )
}
