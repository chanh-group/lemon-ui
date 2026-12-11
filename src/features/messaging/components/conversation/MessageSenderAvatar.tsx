import { UserAvatar } from '@/components/common/UserAvatar'

/** Attach to the bubble's relative wrapper; footer height cannot move this avatar. */
export function MessageSenderAvatar({ name, src }: { name: string; src?: string | null }) {
  return (
    <span className="absolute right-full bottom-0 mr-2.5">
      <UserAvatar size={28} name={name} src={src} />
    </span>
  )
}
