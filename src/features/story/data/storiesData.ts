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

/** Vùng an toàn dùng chung giữa Editor và Viewer (tránh thanh tiến trình phía trên và footer phía dưới). */
export const STORY_TEXT_SAFE_AREA_CLASS = 'absolute inset-x-[6%] top-[14%] bottom-[16%]'

export function clampTextPosition(pos: StoryTextPosition): StoryTextPosition {
  const clamp = (val: number, min: number, max: number) =>
    Math.round(Math.min(max, Math.max(min, val)) * 10) / 10
  return {
    x: clamp(pos.x, TEXT_POS_X_MIN, TEXT_POS_X_MAX),
    y: clamp(pos.y, TEXT_POS_Y_MIN, TEXT_POS_Y_MAX),
  }
}

/**
 * Đặt vị trí theo tỷ lệ [0..100] trong vùng an toàn:
 * left: x%, translateX(-x%) đảm bảo ở 0% mép trái khớp 0%, ở 50% căn giữa, ở 100% mép phải khớp 100% —
 * không bao giờ bị cắt chữ dù nội dung dài nhiều dòng hay màn hình nhỏ.
 */
export function storyTextPositionStyle(position: StoryTextPosition) {
  const clamped = clampTextPosition(position)
  return {
    left: `${clamped.x}%`,
    top: `${clamped.y}%`,
    transform: `translate(-${clamped.x}%, -${clamped.y}%)`,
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
export function storyTime(story: StoryEntry, nowLabel: string): string {
  return story.time || nowLabel
}

/** Tên hiển thị của tin — tin không caption fallback nhãn trung tính (i18n). */
export function storyDisplayName(story: StoryEntry, t: TFunction): string {
  return story.name || t('chat.unnamedStory')
}
