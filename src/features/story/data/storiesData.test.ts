import { describe, expect, it, vi } from 'vitest'
import { MOCK_STORIES } from './mockData'
import {
  clampTextPosition,
  DEFAULT_TEXT_POSITION,
  encodeStoryBackground,
  parseStoryBackground,
  storyTextPositionStyle,
  storyTime,
  TEXT_POS_X_MAX,
  TEXT_POS_X_MIN,
  TEXT_POS_Y_MAX,
  TEXT_POS_Y_MIN,
  TEXT_STORY_BG,
} from './storiesData'

describe('story time', () => {
  it('localizes the fixed mock story ages without changing their semantics', () => {
    const clock = vi
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse(MOCK_STORIES[0].createdAt!) + 12 * 60_000)
    try {
      expect(MOCK_STORIES.map((story) => storyTime(story, 'now', 'en'))).toEqual([
        '12 minutes ago',
        '40 minutes ago',
        '2 hours ago',
        '5 hours ago',
        'yesterday',
        'yesterday',
      ])
      expect(MOCK_STORIES.map((story) => storyTime(story, 'bây giờ', 'vi'))).toEqual([
        '12 phút trước',
        '40 phút trước',
        '2 giờ trước',
        '5 giờ trước',
        'Hôm qua',
        'Hôm qua',
      ])
    } finally {
      clock.mockRestore()
    }
  })

  it('localizes relative dates and preserves archived dates and invalid fallbacks', () => {
    const story = {
      id: 's',
      name: '',
      time: '',
      viewed: false,
      online: false,
      createdAt: new Date(Date.now() - 3 * 86400_000).toISOString(),
    }
    expect(storyTime(story, 'now', 'en')).toBe('3 days ago')
    expect(storyTime(story, 'now', 'vi')).toBe('3 ngày trước')
    const archived = { ...story, archived: true, createdAt: '2020-01-01T12:00:00Z', time: 'stale' }
    expect(storyTime(archived, 'now', 'en')).toBe(
      new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(archived.createdAt)),
    )
    expect(storyTime({ ...archived, createdAt: 'invalid' }, 'now', 'en')).toBe('stale')
    expect(storyTime({ ...story, time: 'stale' }, 'now', 'en')).toBe('3 days ago')
    expect(storyTime({ ...story, createdAt: 'invalid' }, 'now', 'en')).toBe('now')
  })
})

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

  it('positions text from left: 0, top: 0 with container-query translate so width never shrinks', () => {
    expect(storyTextPositionStyle({ x: 0, y: 0 })).toEqual({
      left: 0,
      top: 0,
      transform: 'translate(calc(max(0px, 100cqw - 100%) * 0), calc(max(0px, 100cqh - 100%) * 0))',
    })
    expect(storyTextPositionStyle({ x: 50, y: 50 })).toEqual({
      left: 0,
      top: 0,
      transform:
        'translate(calc(max(0px, 100cqw - 100%) * 0.5), calc(max(0px, 100cqh - 100%) * 0.5))',
    })
    expect(storyTextPositionStyle({ x: 100, y: 100 })).toEqual({
      left: 0,
      top: 0,
      transform: 'translate(calc(max(0px, 100cqw - 100%) * 1), calc(max(0px, 100cqh - 100%) * 1))',
    })
  })
})
