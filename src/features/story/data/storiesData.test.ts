import { describe, expect, it } from 'vitest'
import {
  clampTextPosition,
  DEFAULT_TEXT_POSITION,
  encodeStoryBackground,
  parseStoryBackground,
  storyTextPositionStyle,
  TEXT_POS_X_MAX,
  TEXT_POS_X_MIN,
  TEXT_POS_Y_MAX,
  TEXT_POS_Y_MIN,
  TEXT_STORY_BG,
} from './storiesData'

describe('story text position helpers', () => {
  it('omits position suffix when text is centered', () => {
    expect(encodeStoryBackground(TEXT_STORY_BG, DEFAULT_TEXT_POSITION)).toBe(TEXT_STORY_BG)
    expect(encodeStoryBackground(TEXT_STORY_BG, { x: 50.2, y: 49.8 })).toBe(TEXT_STORY_BG)
  })

  it('encodes and parses custom coordinates within safe canvas bounds', () => {
    const encoded = encodeStoryBackground(TEXT_STORY_BG, { x: 32.4, y: 71.8 })
    expect(encoded).toBe(`${TEXT_STORY_BG}|pos:32.4,71.8`)
    expect(encoded.length).toBeLessThanOrEqual(200)

    expect(parseStoryBackground(encoded)).toEqual({
      gradientClass: TEXT_STORY_BG,
      position: { x: 32.4, y: 71.8 },
    })
  })

  it('clamps out-of-bounds coordinates safely', () => {
    expect(clampTextPosition({ x: -10, y: 120 })).toEqual({
      x: TEXT_POS_X_MIN,
      y: TEXT_POS_Y_MAX,
    })
    expect(clampTextPosition({ x: 120, y: -5 })).toEqual({
      x: TEXT_POS_X_MAX,
      y: TEXT_POS_Y_MIN,
    })
  })

  it('falls back to default gradient and center position for legacy or malformed values', () => {
    expect(parseStoryBackground(null)).toEqual({
      gradientClass: TEXT_STORY_BG,
      position: DEFAULT_TEXT_POSITION,
    })
    expect(parseStoryBackground('from-sky-400 to-indigo-500')).toEqual({
      gradientClass: 'from-sky-400 to-indigo-500',
      position: DEFAULT_TEXT_POSITION,
    })
    expect(parseStoryBackground(`${TEXT_STORY_BG}|pos:abc,xyz`)).toEqual({
      gradientClass: TEXT_STORY_BG,
      position: DEFAULT_TEXT_POSITION,
    })
  })

  it('positions text with matching translate(-x%, -y%) so all 4 edges stay inside the safe area', () => {
    expect(storyTextPositionStyle({ x: 0, y: 0 })).toEqual({
      left: '0%',
      top: '0%',
      transform: 'translate(-0%, -0%)',
    })
    expect(storyTextPositionStyle({ x: 50, y: 50 })).toEqual({
      left: '50%',
      top: '50%',
      transform: 'translate(-50%, -50%)',
    })
    expect(storyTextPositionStyle({ x: 100, y: 100 })).toEqual({
      left: '100%',
      top: '100%',
      transform: 'translate(-100%, -100%)',
    })
  })
})
