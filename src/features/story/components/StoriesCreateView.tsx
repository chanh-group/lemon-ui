import { StoryIdentity, STORY_IDENTITY_ROW } from './StoryIdentity'
import {
  SIDEBAR_PANEL_WIDTH,
  SIDEBAR_HEADER,
  SIDEBAR_HEADING,
  SIDEBAR_BACK_BUTTON,
} from '@/features/shell/layout'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft01Icon as BackData } from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
const Back = createIcon(BackData)
import { ROUTES } from '@/config/constants'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'
import { useMe } from '@/features/auth/api'
import { StoryAccountGate } from './StoryAccountGate'
import type { StoryEntry } from '@/features/story/types/story.types'
import type {
  CreateMediaStoryPayload,
  CreateTextStoryPayload,
} from '@/features/story/api/stories.api'
import {
  useCreateMediaStory,
  useCreateTextStory,
  useStoriesList,
} from '@/features/story/hooks/useStories'
import { SideNav } from '@/features/shell/components/SideNav'
import { useSidebarPanel } from '@/features/shell/components/SidebarPanelContext'
import { StoryViewer } from '@/features/story/components/StoryViewer'
import { ChooseStoryType } from './ChooseStoryType'
import { TextStoryEditor } from './TextStoryEditor'
import { MediaStoryEditor } from './MediaStoryEditor'
import { StoryAudienceSelector, type StoryAudienceMode } from './StoryAudienceSelector'
import { useQuery } from '@tanstack/react-query'
import { getAllStoryAudienceFriends } from '@/features/friend/api/friend.api'
import {
  clampTextPosition,
  DEFAULT_TEXT_POSITION,
  isDefaultTextPosition,
  type StoryTextPosition,
} from '@/features/story/data/storiesData'
import { groupStories } from '@/features/story/utils/storyGroups'

type StoryStep = 'choose' | 'media' | 'text'

/** Màn đăng tin (/stories/create) — kiểu Facebook: panel trái "Tin của bạn", view to bên phải. */
export function StoriesCreateView() {
  return (
    <StoryAccountGate>
      {(user) => <StoriesCreateContent key={user.id} user={user} />}
    </StoryAccountGate>
  )
}

function StoriesCreateContent({ user }: { user: NonNullable<ReturnType<typeof useMe>['data']> }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { open: sidebarOpen, toggle: toggleSidebar } = useSidebarPanel()
  const isDesktop = useMediaQuery('(min-width: 48rem)')
  const [step, setStep] = useState<StoryStep>('choose')
  const draftKey = `story-text-draft:${user.id}`
  const [draftText, setDraftText] = useState(() => {
    try {
      return localStorage.getItem(draftKey) ?? ''
    } catch {
      return ''
    }
  })
  const draftPosKey = `story-text-draft-pos:${user.id}`
  const [draftPosition, setDraftPosition] = useState<StoryTextPosition>(() => {
    try {
      const raw = localStorage.getItem(draftPosKey)
      if (!raw) return DEFAULT_TEXT_POSITION
      const parsed = JSON.parse(raw) as Partial<StoryTextPosition>
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        return clampTextPosition({ x: parsed.x, y: parsed.y })
      }
    } catch {
      /* Ignore invalid stored position. */
    }
    return DEFAULT_TEXT_POSITION
  })
  const changeDraftPosition = (pos: StoryTextPosition) => {
    const clamped = clampTextPosition(pos)
    setDraftPosition(clamped)
    try {
      if (isDefaultTextPosition(clamped)) localStorage.removeItem(draftPosKey)
      else localStorage.setItem(draftPosKey, JSON.stringify(clamped))
    } catch {
      /* Editing remains available when storage is blocked. */
    }
  }
  const changeDraft = (value: string) => {
    setDraftText(value)
    try {
      if (value) localStorage.setItem(draftKey, value)
      else localStorage.removeItem(draftKey)
    } catch {
      /* Editing remains available when storage is blocked. */
    }
  }
  const [audienceMode, setAudienceMode] = useState<StoryAudienceMode>('ALL_FRIENDS')
  const [audienceIds, setAudienceIds] = useState<string[]>([])
  const createText = useCreateTextStory()
  const createMedia = useCreateMediaStory()
  const friends = useQuery({
    queryKey: ['story-audience-friends', user?.id],
    queryFn: getAllStoryAudienceFriends,
    enabled: Boolean(user?.id),
  })
  const audienceReady =
    audienceMode === 'ALL_FRIENDS' ||
    (!friends.isLoading &&
      !friends.isError &&
      audienceIds.length > 0 &&
      audienceIds.every((id) => friends.data?.some((friend) => friend.id === id)))
  const audience = {
    audienceMode,
    audienceUserIds: audienceMode === 'ALL_FRIENDS' ? undefined : audienceIds,
  }
  const selector = (
    <StoryAudienceSelector
      mode={audienceMode}
      selected={audienceIds}
      friends={friends.data ?? []}
      loading={friends.isLoading}
      error={friends.isError}
      disabled={createText.isPending || createMedia.isPending}
      onRetry={() => void friends.refetch()}
      onChange={(mode, ids) => {
        setAudienceMode(mode)
        setAudienceIds(ids)
      }}
    />
  )
  const [viewingOwn, setViewingOwn] = useState<StoryEntry | null>(null)
  const [mediaControls, setMediaControls] = useState<HTMLDivElement | null>(null)

  const userName = user?.fullName ?? user?.username ?? 'Lemon User'
  const backToStories = () => navigate(ROUTES.stories)
  const stories = useStoriesList(user?.id).data ?? []
  const myStories = stories.filter((s) => s.mine)
  const myGroup = groupStories(myStories)[0]
  const showingEditor = step !== 'choose'

  const shareText = (payload: CreateTextStoryPayload) => {
    if (!audienceReady) {
      toast.error(t('chat.storyAudienceRequired'))
      return
    }
    createText.mutate(
      { ...payload, ...audience },
      {
        onError: (error) => toast.error(error.message),
        onSuccess: () => {
          changeDraft('')
          changeDraftPosition(DEFAULT_TEXT_POSITION)
          toast.success(t('chat.storyCreated'))
          backToStories()
        },
      },
    )
  }

  const [mediaUploadProgress, setMediaUploadProgress] = useState<number | null>(null)

  const shareMedia = (payload: CreateMediaStoryPayload) => {
    if (!audienceReady) {
      toast.error(t('chat.storyAudienceRequired'))
      return
    }
    createMedia.mutate(
      { ...payload, ...audience },
      {
        onError: (error) => toast.error(error.message),
        onSuccess: () => {
          toast.success(t('chat.storyCreated'))
          backToStories()
        },
        onSettled: () => setMediaUploadProgress(null),
      },
    )
  }

  const shareMediaPayload = (file: File, captionText: string, durationMs?: number) => {
    setMediaUploadProgress(null)
    shareMedia({ file, captionText, durationMs, onProgress: setMediaUploadProgress })
  }
  return (
    <main
      className={`flex h-dvh w-full bg-background pb-16 text-foreground md:overflow-hidden md:pb-0 ${step === 'media' ? 'flex-col overflow-y-auto md:flex-row' : 'overflow-hidden'}`}
    >
      <SideNav
        active="stories"
        onOpenSettings={() => navigate(ROUTES.settings)}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={toggleSidebar}
        mobileBarVisible={true}
      />

      {/* Panel trái — "Tin của bạn" (kiểu Facebook) */}
      <div
        className={cn(
          'flex min-h-0 w-full min-w-0 flex-col border-r border-border bg-card md:h-full',
          SIDEBAR_PANEL_WIDTH,
          step === 'media' ? 'shrink-0' : 'h-full flex-1',
          !sidebarOpen && 'md:hidden',
        )}
      >
        <header className={SIDEBAR_HEADER}>
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={backToStories}
              aria-label={t('chat.backToList')}
              className={SIDEBAR_BACK_BUTTON}
            >
              <Back className="size-5" aria-hidden="true" />
            </button>
            <h1 className={SIDEBAR_HEADING}>{t('chat.yourStory')}</h1>
          </div>
        </header>

        {/* Tài khoản đích */}
        <div className="border-b border-border px-2">
          <div className={STORY_IDENTITY_ROW}>
            <StoryIdentity
              name={userName}
              avatarUrl={user?.avatarUrl}
              title={<span className="truncate">{userName}</span>}
              subtitle={t('chat.addToStoryHint')}
              avatarAction={{
                label: t('chat.yourStory'),
                disabled: !myGroup,
                onClick: () => myGroup && setViewingOwn(myGroup.startStory),
              }}
            />
          </div>
        </div>

        {showingEditor && (
          <div className={step === 'text' ? 'hidden md:block' : ''}>{selector}</div>
        )}

        {/* Trên mobile, panel lựa chọn nằm dưới thông tin tài khoản; panel desktop bị ẩn ở breakpoint md. */}
        {step === 'choose' && (
          <div className="min-h-0 flex-1 overflow-y-auto md:hidden">
            <ChooseStoryType
              onPickMedia={() => setStep('media')}
              onPickText={() => setStep('text')}
            />
          </div>
        )}

        {step === 'media' && (
          <div ref={setMediaControls} className="md:min-h-0 md:overflow-y-auto" />
        )}
      </div>

      {/* View lớn bên phải — nội dung bước đang chọn (kiểu Facebook) */}
      <section
        aria-label={step === 'choose' ? t('chat.createStoryTitle') : t('chat.storyEditor')}
        className={`min-h-0 min-w-0 md:block md:h-full md:flex-1 md:overflow-y-auto ${step === 'media' ? 'block shrink-0' : 'hidden'}`}
      >
        <div
          className={
            showingEditor ? 'mx-auto h-full w-full max-w-5xl' : 'mx-auto h-full w-full max-w-2xl'
          }
        >
          {step === 'choose' && (
            <ChooseStoryType
              onPickMedia={() => setStep('media')}
              onPickText={() => setStep('text')}
            />
          )}
          {step === 'text' && (
            <TextStoryEditor
              onDiscard={() => {
                changeDraft('')
                changeDraftPosition(DEFAULT_TEXT_POSITION)
                setStep('choose')
              }}
              text={draftText}
              onTextChange={changeDraft}
              position={draftPosition}
              onPositionChange={changeDraftPosition}
              onShare={shareText}
              isSharing={createText.isPending}
            />
          )}
          {step === 'media' && (
            <MediaStoryEditor
              onDiscard={() => setStep('choose')}
              onShare={shareMediaPayload}
              isSharing={createMedia.isPending}
              uploadProgress={mediaUploadProgress}
              controlsTarget={sidebarOpen || !isDesktop ? (mediaControls ?? undefined) : undefined}
            />
          )}
        </div>
      </section>

      {/* Mobile (<md): editor mở overlay toàn màn */}
      {step === 'text' && (
        <div className="fixed inset-x-0 bottom-16 top-0 z-40 overflow-y-auto bg-background md:hidden">
          {selector}
          <TextStoryEditor
            onDiscard={() => {
              changeDraft('')
              changeDraftPosition(DEFAULT_TEXT_POSITION)
              setStep('choose')
            }}
            text={draftText}
            onTextChange={changeDraft}
            position={draftPosition}
            onPositionChange={changeDraftPosition}
            onShare={shareText}
            isSharing={createText.isPending}
          />
        </div>
      )}

      {viewingOwn && myGroup && (
        <StoryViewer
          key={viewingOwn.id}
          story={myGroup.stories.find((s) => s.id === viewingOwn.id) ?? viewingOwn}
          stories={myGroup.stories}
          onSelectStory={setViewingOwn}
          onClose={() => setViewingOwn(null)}
        />
      )}
    </main>
  )
}
