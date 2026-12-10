import type { StoryEntry } from '@/features/story/types/story.types'

const referenceTime = Date.now()

export const MOCK_STORIES: StoryEntry[] = [
  {
    id: 's1',
    name: 'Mai Anh',
    time: '',
    createdAt: new Date(referenceTime - 12 * 60_000).toISOString(),
    viewed: false,
    online: true,
  },
  {
    id: 's2',
    name: 'Anh Khoa',
    time: '',
    createdAt: new Date(referenceTime - 40 * 60_000).toISOString(),
    viewed: false,
    online: true,
  },
  {
    id: 's3',
    name: 'Thu Phương',
    time: '',
    createdAt: new Date(referenceTime - 120 * 60_000).toISOString(),
    viewed: false,
    online: false,
  },
  {
    id: 's4',
    name: 'Chị Linh',
    time: '',
    createdAt: new Date(referenceTime - 300 * 60_000).toISOString(),
    viewed: true,
    online: true,
  },
  {
    id: 's5',
    name: 'Đức Minh',
    time: '',
    createdAt: new Date(referenceTime - 1440 * 60_000).toISOString(),
    viewed: true,
    online: false,
  },
  {
    id: 's6',
    name: 'CLB Chạy bộ',
    time: '',
    createdAt: new Date(referenceTime - 1440 * 60_000).toISOString(),
    viewed: true,
    online: false,
  },
]
