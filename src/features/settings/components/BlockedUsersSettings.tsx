import { UserBlock01Icon } from '@hugeicons/core-free-icons'
import { createIcon } from '@/components/icons/hugeIcon'
import { useTranslation } from 'react-i18next'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { useBlockedUsers } from '@/features/friend/hooks/useRelationships'
import type { BlockedUser } from '@/features/friend/types/relationship.types'
import { UnblockUserButton } from '@/features/friend/components/UnblockUserButton'

const BlockIcon = createIcon(UserBlock01Icon)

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
      <section
        aria-label={t('chat.blockedUsers')}
        className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
      >
        {query.isPending && (
          <p role="status" className="px-6 py-16 text-center text-sm text-muted-foreground">
            {t('common.loading')}
          </p>
        )}
        {query.isError && !query.isFetchNextPageError && (
          <div
            role="alert"
            className="space-y-3 border-b border-border px-6 py-6 text-center text-sm"
          >
            <p>{t('chat.blockedUsersLoadError')}</p>
            <Button variant="outline" onClick={() => void query.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        )}
        {query.isSuccess && !items.length && !query.hasNextPage && (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <span className="mb-4 grid size-14 place-items-center rounded-2xl bg-muted text-brand-ink">
              <BlockIcon className="size-6" aria-hidden="true" />
            </span>
            <h3 className="font-semibold text-foreground">{t('chat.noBlockedUsers')}</h3>
            <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
              {t('chat.blockedUsersEmptyDescription')}
            </p>
          </div>
        )}
        {items.length > 0 && (
          <ul className="divide-y divide-border px-4 sm:px-6">
            {items.map((item) => {
              const name =
                item.user?.fullName || item.user?.username || t('chat.unavailableAccount')
              return (
                <li key={item.blockedUserId} className="flex items-center gap-3 py-4">
                  <UserAvatar size={40} name={name} src={item.user?.avatarUrl} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium" title={name}>
                      {name}
                    </p>
                    {item.user && (
                      <p className="truncate text-sm text-muted-foreground">
                        @{item.user.username}
                      </p>
                    )}
                  </div>
                  <UnblockUserButton
                    userId={item.blockedUserId}
                    blockId={item.blockId}
                    name={name}
                  />
                </li>
              )
            })}
          </ul>
        )}
        {query.hasNextPage && (
          <div className="flex justify-center border-t border-border p-4">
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
          </div>
        )}
      </section>
    </div>
  )
}
