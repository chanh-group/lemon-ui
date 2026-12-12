import type { CSSProperties } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { avatarColor, initials } from '@/lib/avatar'
import { useAvatarSrc } from '@/lib/avatar-loader'
import { avatarSizeStyle, type AvatarSize } from './avatarSizes'

interface UserAvatarProps {
  name?: string | null
  /** Ảnh thật từ backend; rỗng/không tải được sẽ tự rơi về chữ cái đầu. */
  src?: string | null
  alt?: string
  className?: string
  size?: AvatarSize
  fallbackDelayMs?: number
  /** Avatar nhóm dạng bo vuông. */
  square?: boolean
}

export function UserAvatar({
  name,
  src,
  alt,
  className,
  size = 44,
  fallbackDelayMs,
  square = false,
}: UserAvatarProps) {
  const resolvedSrc = useAvatarSrc(src)
  const safeName = name?.trim() || 'User'
  const label = alt ?? safeName

  return (
    <Avatar
      key={resolvedSrc || 'no-avatar'}
      className={cn(
        'size-(--avatar-size) ring-1 ring-border sm:size-(--avatar-size-sm)',
        square && 'rounded-[25%]',
        className,
      )}
      style={avatarSizeStyle(size) as CSSProperties}
    >
      {resolvedSrc ? (
        <AvatarImage src={resolvedSrc} alt={label} className="rounded-[inherit] object-cover" />
      ) : null}
      <AvatarFallback
        delayMs={fallbackDelayMs ?? (resolvedSrc ? 300 : undefined)}
        className="rounded-[inherit] text-(length:--avatar-font-size) leading-none font-bold sm:text-(length:--avatar-font-size-sm)"
        style={{
          backgroundColor: `var(--avatar-fallback-background, ${avatarColor(safeName)})`,
          color: 'var(--avatar-fallback-foreground, #172b20)',
        }}
      >
        {initials(safeName)}
      </AvatarFallback>
    </Avatar>
  )
}
