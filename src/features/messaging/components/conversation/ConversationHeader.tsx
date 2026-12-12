import { STORY_AVATAR_RING, type StoryAvatarState } from '@/features/story/constants'
import { useTranslation } from 'react-i18next'
import {
  ChevronLeftIcon as ChevronLeftData,
  MoreVerticalIcon as MoreVerticalData,
  CallIcon as PhoneData,
  Video01Icon as VideoData,
} from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
const ChevronLeft = createIcon(ChevronLeftData)
const MoreVertical = createIcon(MoreVerticalData)
const Phone = createIcon(PhoneData)
const Video = createIcon(VideoData)
import { UserAvatar } from '@/components/common/UserAvatar'
import { cn } from '@/lib/utils'
import type { Conversation } from '@/features/conversation/types/conversation.types'

interface ConversationHeaderProps {
  conversation: Conversation
  showBack: boolean
  onBack?: () => void
  onToggleInfo?: () => void
  isInfoOpen?: boolean
  onVoiceCall?: () => void
  onVideoCall?: () => void
  storyState?: StoryAvatarState
  onOpenStory?: () => void
}

export function ConversationHeader({
  conversation,
  showBack,
  onBack,
  onToggleInfo,
  isInfoOpen,
  onVoiceCall,
  onVideoCall,
  onOpenStory,
  storyState,
}: ConversationHeaderProps) {
  const { t } = useTranslation()

  return (
    <header
      className={cn(
        'flex shrink-0 items-center gap-3 border-b border-border bg-card/95 px-3 py-2.5 backdrop-blur sm:px-5',
      )}
    >
      {showBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label={t('chat.backToList')}
          className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-xl text-foreground transition-colors hover:bg-muted md:hidden"
        >
          <ChevronLeft className="size-5" aria-hidden="true" />
        </button>
      )}
      <span className="relative shrink-0">
        {onOpenStory ? (
          <button
            type="button"
            onClick={onOpenStory}
            aria-label={t('chat.storyOf', { name: conversation.name })}
            className="rounded-full"
          >
            <UserAvatar
              size={40}
              name={conversation.name}
              src={conversation.isGroup ? conversation.avatarUrl : conversation.partnerAvatar}
              className={storyState ? STORY_AVATAR_RING[storyState] : undefined}
            />
          </button>
        ) : (
          <UserAvatar
            size={40}
            name={conversation.name}
            src={conversation.isGroup ? conversation.avatarUrl : conversation.partnerAvatar}
            square={conversation.isGroup}
          />
        )}
        {conversation.online && (
          <span
            className="absolute right-0 bottom-0 size-2.5 rounded-full bg-success ring-2 ring-card"
            title={t('chat.online')}
            aria-hidden="true"
          />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[15px] font-bold text-foreground">{conversation.name}</h2>
        <p className="truncate text-xs text-muted-foreground">
          {conversation.isGroup
            ? t('chat.groupMemberCount', { count: conversation.memberCount ?? 0 })
            : conversation.online
              ? t('chat.online')
              : (conversation.lastActive ?? t('chat.offline'))}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {onVoiceCall && (
          <button
            type="button"
            aria-label={t('chat.voiceCall')}
            title={t('chat.voiceCall')}
            onClick={onVoiceCall}
            disabled={!onVoiceCall}
            className="chat-icon-btn grid size-11 min-h-11 min-w-11 place-items-center rounded-xl text-brand-ink transition-all duration-150 hover:bg-muted active:scale-95"
          >
            <Phone className="size-5" aria-hidden="true" />
          </button>
        )}
        {onVideoCall && (
          <button
            type="button"
            aria-label={t('chat.videoCall')}
            title={t('chat.videoCall')}
            onClick={onVideoCall}
            disabled={!onVideoCall}
            className="chat-icon-btn grid size-11 min-h-11 min-w-11 place-items-center rounded-xl text-brand-ink transition-all duration-150 hover:bg-muted active:scale-95"
          >
            <Video className="size-5" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={onToggleInfo}
          aria-label={t('chat.conversationInfo')}
          title={t('chat.conversationInfo')}
          aria-expanded={isInfoOpen}
          className={cn(
            'chat-icon-btn grid size-11 min-h-11 min-w-11 place-items-center rounded-xl transition-all duration-150 active:scale-95',
            isInfoOpen
              ? 'bg-muted text-foreground ring-1 ring-border shadow-xs'
              : 'text-brand-ink hover:bg-muted',
          )}
        >
          <MoreVertical className="size-5" aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}
