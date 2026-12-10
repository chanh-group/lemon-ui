import type { CSSProperties } from 'react'
import type { TFunction } from 'i18next'
import type { StoryEntry } from '@/features/story/types/story.types'

/** Nền cố định cho tin văn bản — không còn chọn chủ đề. */
export const TEXT_STORY_BG = 'from-lime-300 via-emerald-400 to-teal-500'

export interface StoryTextPosition {
  x: number
  y: number
}

export const DEFAULT_TEXT_POSITION: StoryTextPosition = { x: 50, y: 50 }
export const TEXT_POS_X_MIN = 0
export const TEXT_POS_X_MAX = 100
export const TEXT_POS_Y_MIN = 0
export const TEXT_POS_Y_MAX = 100

/**
 * Vùng an toàn dùng chung giữa Editor và Viewer:
 * chừa tối thiểu 5.25rem (84px) phía trên cho header + nút điều khiển và 4.75rem (76px) phía dưới cho footer
 * để chữ không bị che ngay cả trên màn hình thấp (vd. 667×375).
 */
export const STORY_TEXT_SAFE_AREA_CLASS =
  'absolute inset-x-[6%] top-[max(14%,5.25rem)] bottom-[max(16%,4.75rem)] [container-type:size]'

export function clampTextPosition(pos: StoryTextPosition): StoryTextPosition {
  const clamp = (val: number, min: number, max: number) =>
    Math.round(Math.min(max, Math.max(min, val)) * 10) / 10
  return {
    x: clamp(pos.x, TEXT_POS_X_MIN, TEXT_POS_X_MAX),
    y: clamp(pos.y, TEXT_POS_Y_MIN, TEXT_POS_Y_MAX),
  }
}

/**
 * Đặt khối chữ ở left: 0, top: 0 để chiều rộng dàn chữ luôn tính trên 100% vùng an toàn
 * (không bị co hẹp khi kéo sang phải), rồi tịnh tiến trong khoảng còn trống [0, safeSize - boxSize].
 */
export function storyTextPositionStyle(position: StoryTextPosition): CSSProperties {
  const clamped = clampTextPosition(position)
  const rx = clamped.x / 100
  const ry = clamped.y / 100
  return {
    left: 0,
    top: 0,
    transform: `translate(calc(max(0px, 100cqw - 100%) * ${rx}), calc(max(0px, 100cqh - 100%) * ${ry}))`,
  }
}

export function isDefaultTextPosition(pos: StoryTextPosition): boolean {
  return (
    Math.abs(pos.x - DEFAULT_TEXT_POSITION.x) < 0.5 &&
    Math.abs(pos.y - DEFAULT_TEXT_POSITION.y) < 0.5
  )
}

/** Mã hóa vị trí chữ vào chuỗi background (tương thích hoàn toàn backend <= 200 ký tự). */
export function encodeStoryBackground(gradientClass: string, position: StoryTextPosition): string {
  const base = gradientClass.split('|pos:')[0].trim() || TEXT_STORY_BG
  const clamped = clampTextPosition(position)
  if (isDefaultTextPosition(clamped)) return base
  return `${base}|pos:${clamped.x},${clamped.y}`
}

/** Tách gradientClass và tọa độ chữ (x%, y%) từ trường background. */
export function parseStoryBackground(raw?: string | null): {
  gradientClass: string
  position: StoryTextPosition
} {
  if (!raw) return { gradientClass: TEXT_STORY_BG, position: DEFAULT_TEXT_POSITION }
  const markerIndex = raw.indexOf('|pos:')
  if (markerIndex === -1) {
    return { gradientClass: raw.trim() || TEXT_STORY_BG, position: DEFAULT_TEXT_POSITION }
  }
  const gradientClass = raw.slice(0, markerIndex).trim() || TEXT_STORY_BG
  const coords = raw.slice(markerIndex + 5).split(',')
  if (coords.length !== 2) return { gradientClass, position: DEFAULT_TEXT_POSITION }
  const x = Number(coords[0])
  const y = Number(coords[1])
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { gradientClass, position: DEFAULT_TEXT_POSITION }
  }
  return { gradientClass, position: clampTextPosition({ x, y }) }
}

/** Thời gian hiển thị — '' trong mock đặt tin mới nghĩa là "Bây giờ". */
export function storyTime(story: StoryEntry, nowLabel: string, locale: string): string {
  const timestamp = story.createdAt ? Date.parse(story.createdAt) : NaN
  if (story.archived) {
    return Number.isFinite(timestamp)
      ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(timestamp)
      : story.time || nowLabel
  }
  if (!Number.isFinite(timestamp)) return story.time || nowLabel
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000))
  if (minutes < 1) return nowLabel
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  if (minutes < 60) return formatter.format(-minutes, 'minute')
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return formatter.format(-hours, 'hour')
  return formatter.format(-Math.floor(hours / 24), 'day')
}

/** Tên hiển thị của tin — tin không caption fallback nhãn trung tính (i18n). */
export function storyDisplayName(story: StoryEntry, t: TFunction): string {
  return story.name || t('chat.unnamedStory')
}
