import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Move, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  clampTextPosition,
  DEFAULT_TEXT_POSITION,
  encodeStoryBackground,
  isDefaultTextPosition,
  STORY_TEXT_SAFE_AREA_CLASS,
  storyTextPositionStyle,
  TEXT_STORY_BG,
  type StoryTextPosition,
} from '@/features/story/data/storiesData'
import { TEXT_STORY_MAX_LENGTH } from '@/features/story/constants'

interface TextStoryEditorProps {
  onDiscard: () => void
  /** Nhận text và background (kèm tọa độ chữ nếu đã di chuyển). */
  onShare: (payload: { text: string; background?: string }) => void
  isSharing: boolean
  text: string
  onTextChange: (value: string) => void
  position?: StoryTextPosition
  onPositionChange?: (pos: StoryTextPosition) => void
}

/** Editor tin văn bản gọn: gõ trực tiếp trên canvas và kéo thả vị trí chữ tự do. */
export function TextStoryEditor({
  onDiscard,
  onShare,
  isSharing,
  text,
  onTextChange,
  position,
  onPositionChange,
}: TextStoryEditorProps) {
  const { t } = useTranslation()
  const [internalPos, setInternalPos] = useState<StoryTextPosition>(DEFAULT_TEXT_POSITION)
  const activePosition = position ?? internalPos
  const updatePosition = (next: StoryTextPosition) => {
    const clamped = clampTextPosition(next)
    if (onPositionChange) onPositionChange(clamped)
    else setInternalPos(clamped)
  }

  const safeAreaRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
  } | null>(null)
  const [dragging, setDragging] = useState(false)
  const canShare = text.trim().length > 0
  const isCentered = isDefaultTextPosition(activePosition)

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isSharing) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: activePosition.x,
      originY: activePosition.y,
    }
    setDragging(true)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    const safeArea = safeAreaRef.current
    const box = boxRef.current
    if (!drag || !safeArea || !box || drag.pointerId !== e.pointerId) return
    const safeRect = safeArea.getBoundingClientRect()
    const boxRect = box.getBoundingClientRect()
    if (safeRect.width <= 0 || safeRect.height <= 0) return
    const travelW = safeRect.width - boxRect.width
    const travelH = safeRect.height - boxRect.height
    const denomW = travelW > 1 ? travelW : safeRect.width
    const denomH = travelH > 1 ? travelH : safeRect.height
    let nextX = drag.originX + ((e.clientX - drag.startX) / denomW) * 100
    let nextY = drag.originY + ((e.clientY - drag.startY) / denomH) * 100
    if (Math.abs(nextX - 50) <= 1.5) nextX = 50
    if (Math.abs(nextY - 50) <= 1.5) nextY = 50
    updatePosition({ x: nextX, y: nextY })
  }

  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null
      setDragging(false)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isSharing) return
    const step = e.shiftKey ? 5 : 2
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      updatePosition({ x: activePosition.x - step, y: activePosition.y })
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      updatePosition({ x: activePosition.x + step, y: activePosition.y })
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      updatePosition({ x: activePosition.x, y: activePosition.y - step })
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      updatePosition({ x: activePosition.x, y: activePosition.y + step })
    } else if (e.key === 'Home') {
      e.preventDefault()
      updatePosition(DEFAULT_TEXT_POSITION)
    }
  }

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 p-4">
      {/* Canvas tin — gõ và kéo thả vị trí chữ trực tiếp như Facebook/Instagram */}
      <div
        className={cn(
          'relative aspect-[9/16] w-[min(100%,460px,calc(56.25dvh-90px))] shrink-0 overflow-hidden rounded-2xl bg-linear-to-br text-center shadow-xl select-none',
          TEXT_STORY_BG,
        )}
      >
        {dragging && (
          <>
            {Math.abs(activePosition.x - 50) <= 2 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 border-l border-dashed border-white/65"
              />
            )}
            {Math.abs(activePosition.y - 50) <= 2 && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 border-t border-dashed border-white/65"
              />
            )}
          </>
        )}

        {!isCentered && !isSharing && (
          <button
            type="button"
            onClick={() => updatePosition(DEFAULT_TEXT_POSITION)}
            aria-label={t('chat.storyResetTextPosition')}
            className="absolute top-3 right-3 z-20 inline-flex items-center gap-1 rounded-full bg-black/35 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-xs transition-colors hover:bg-black/55"
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            <span>{t('chat.storyResetTextPosition')}</span>
          </button>
        )}

        <div ref={safeAreaRef} className={STORY_TEXT_SAFE_AREA_CLASS}>
          <div
            ref={boxRef}
            data-testid="story-text-box"
            data-pos-x={activePosition.x}
            data-pos-y={activePosition.y}
            style={storyTextPositionStyle(activePosition)}
            className="absolute z-10 w-max max-w-full max-h-full"
          >
            {/* Tay cầm kéo nổi ngoài layout khối chữ để tọa độ chữ khớp 1:1 với StoryViewer */}
            <button
              type="button"
              disabled={isSharing}
              aria-label={t('chat.storyMoveText')}
              title={t('chat.storyMoveText')}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={handleKeyDown}
              className={cn(
                'absolute left-1/2 z-20 inline-flex -translate-x-1/2 touch-none items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-white/90 transition-all',
                activePosition.y < 15 ? '-bottom-8' : '-top-8',
                dragging
                  ? 'cursor-grabbing bg-black/50 ring-1 ring-white/50'
                  : 'cursor-grab bg-black/25 hover:bg-black/40',
                isSharing && 'pointer-events-none opacity-40',
              )}
            >
              <Move className="size-3" aria-hidden="true" />
              <span>{t('chat.storyMoveTextHint')}</span>
            </button>

            <div className="grid max-h-full max-w-full overflow-y-auto">
              <span
                aria-hidden="true"
                className="pointer-events-none invisible col-start-1 row-start-1 whitespace-pre-wrap break-words px-1 text-center text-xl font-bold sm:text-2xl"
              >
                {`${text || t('chat.addTextHint')}\u200b`}
              </span>
              <textarea
                value={text}
                disabled={isSharing}
                onChange={(e) => onTextChange(e.target.value)}
                placeholder={t('chat.addTextHint')}
                aria-label={t('chat.addTextHint')}
                rows={1}
                maxLength={TEXT_STORY_MAX_LENGTH}
                className="col-start-1 row-start-1 h-full w-full resize-none overflow-hidden bg-transparent px-1 text-center text-xl font-bold text-white drop-shadow-md outline-none placeholder:font-semibold placeholder:text-white/70 sm:text-2xl"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Footer: Bỏ / Chia sẻ */}
      <div className="flex w-[min(100%,460px,calc(56.25dvh-90px))] items-center justify-between pb-2">
        <button
          type="button"
          onClick={onDiscard}
          disabled={isSharing}
          aria-label={t('chat.discard')}
          className="rounded-xl bg-muted px-4 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-border hover:text-foreground"
        >
          {t('chat.discard')}
        </button>
        <button
          type="button"
          onClick={() =>
            canShare &&
            onShare({
              text: text.trim(),
              background: encodeStoryBackground(TEXT_STORY_BG, activePosition),
            })
          }
          disabled={!canShare || isSharing}
          aria-label={t('chat.shareStory')}
          className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground shadow-sm transition-all hover:opacity-90 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {isSharing ? t('chat.pending') : t('chat.shareStory')}
        </button>
      </div>
    </div>
  )
}
