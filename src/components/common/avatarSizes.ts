/** Diameter and fallback typography are one token; consumers only choose the diameter. */
const AVATAR_FONT_SIZES = {
  28: 10,
  32: 11,
  36: 12,
  40: 13,
  44: 14,
  48: 16,
  56: 18,
  64: 21,
  80: 26,
  96: 32,
  112: 36,
  128: 42,
  160: 52,
  176: 56,
} as const

type FixedAvatarSize = keyof typeof AVATAR_FONT_SIZES
type AvatarSizeToken = FixedAvatarSize | 'call-tile'
export type AvatarSize = AvatarSizeToken | { base: AvatarSizeToken; sm: AvatarSizeToken }

function token(size: AvatarSizeToken) {
  if (size === 'call-tile') {
    return { diameter: 'clamp(2.25rem, 10vh, 5rem)', font: 'clamp(0.75rem, 3.25vh, 1.625rem)' }
  }
  return { diameter: `${size / 16}rem`, font: `${AVATAR_FONT_SIZES[size] / 16}rem` }
}

export function avatarSizeStyle(size: AvatarSize) {
  const base = token(typeof size === 'object' ? size.base : size)
  const sm = typeof size === 'object' ? token(size.sm) : base
  return {
    '--avatar-size': base.diameter,
    '--avatar-font-size': base.font,
    '--avatar-size-sm': sm.diameter,
    '--avatar-font-size-sm': sm.font,
  }
}
