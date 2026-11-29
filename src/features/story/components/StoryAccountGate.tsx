import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useMe } from '@/features/auth/api'
import { Loading } from '@/components/common/Loading'
import { ErrorState } from '@/components/common/ErrorState'

export function StoryAccountGate({
  children,
}: {
  children: (user: NonNullable<ReturnType<typeof useMe>['data']>) => ReactNode
}) {
  const { t } = useTranslation()
  const { data: user, isError, refetch } = useMe()
  if (!user) {
    return isError ? (
      <ErrorState onRetry={() => void refetch()} />
    ) : (
      <Loading label={t('common.loading')} />
    )
  }
  return children(user)
}
