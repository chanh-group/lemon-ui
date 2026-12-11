import { useTranslation } from 'react-i18next'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { useBlockedUsers } from '@/features/friend/hooks/useRelationships'
import type { BlockedUser } from '@/features/friend/types/relationship.types'
import { UnblockUserButton } from '@/features/friend/components/UnblockUserButton'

export function BlockedUsersSettings() {
  const { t } = useTranslation()
  const query = useBlockedUsers(true)
  const byUser = new Map<string, BlockedUser>()
  for (const item of query.data?.pages.flatMap((page) => page.items) ?? []) {
    const previous = byUser.get(item.blockedUserId)
    if (
      !previous ||
      item.blockedAt > previous.blockedAt ||
      (item.blockedAt === previous.blockedAt && item.blockId > previous.blockId)
    )
      byUser.set(item.blockedUserId, item)
  }
  const items = [...byUser.values()]
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold">{t('chat.blockedUsers')}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t('chat.blockedUsersDescription')}</p>
      </div>
      {query.isPending && <p role="status">{t('common.loading')}</p>}
      {query.isError && !query.isFetchNextPageError && (
        <div role="alert">
          <p>{t('chat.blockedUsersLoadError')}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}
      {query.isSuccess && !items.length && !query.hasNextPage && <p>{t('chat.noBlockedUsers')}</p>}
      <ul className="divide-y divide-border">
        {items.map((item) => {
          const name = item.user?.fullName || item.user?.username || t('chat.unavailableAccount')
          return (
            <li key={item.blockedUserId} className="flex items-center gap-3 py-4">
              <UserAvatar name={name} src={item.user?.avatarUrl} className="size-10 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" title={name}>
                  {name}
                </p>
                {item.user && (
                  <p className="truncate text-sm text-muted-foreground">@{item.user.username}</p>
                )}
              </div>
              <UnblockUserButton userId={item.blockedUserId} blockId={item.blockId} name={name} />
            </li>
          )
        })}
      </ul>
      {query.hasNextPage && (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t(
            query.isFetchNextPageError
              ? 'common.retry'
              : query.isFetchingNextPage
                ? 'common.loading'
                : 'chat.loadMore',
          )}
        </Button>
      )}
    </div>
  )
}
