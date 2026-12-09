import { Component, Suspense, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

export function RouteFallback() {
  const { t } = useTranslation()
  return (
    <div
      className="flex min-h-dvh w-full items-center justify-center bg-background text-muted-foreground"
      role="status"
      aria-busy="true"
      aria-label={t('common.loading')}
    >
      <div className="size-7 animate-spin rounded-full border-2 border-border border-t-primary" />
    </div>
  )
}

interface ChunkErrorBoundaryProps {
  children: ReactNode
  resetKey?: string
  onError?: () => void
  onRetry: () => void
  title: string
  message: string
  retryLabel: string
}

interface ChunkErrorBoundaryState {
  hasError: boolean
  resetKey?: string
}

class ChunkErrorBoundaryInner extends Component<ChunkErrorBoundaryProps, ChunkErrorBoundaryState> {
  state: ChunkErrorBoundaryState = { hasError: false, resetKey: this.props.resetKey }

  static getDerivedStateFromProps(
    props: ChunkErrorBoundaryProps,
    state: ChunkErrorBoundaryState,
  ): ChunkErrorBoundaryState | null {
    return props.resetKey === state.resetKey ? null : { hasError: false, resetKey: props.resetKey }
  }

  static getDerivedStateFromError(): Partial<ChunkErrorBoundaryState> {
    return { hasError: true }
  }

  componentDidCatch() {
    this.props.onError?.()
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className="flex min-h-dvh w-full flex-col items-center justify-center gap-3 bg-background p-6 text-center"
          role="alert"
        >
          <h2 className="text-base font-semibold text-foreground">{this.props.title}</h2>
          <p className="max-w-sm text-sm text-muted-foreground">{this.props.message}</p>
          <button
            type="button"
            onClick={this.props.onRetry}
            className="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            {this.props.retryLabel}
          </button>
        </div>
      )
    }

    return this.props.children
  }
}

export function RouteSuspense({
  children,
  resetKey,
  onError,
  // React.lazy retains a rejected import for this document.
  onRetry = () => window.location.reload(),
}: {
  children: ReactNode
  resetKey?: string
  onError?: () => void
  onRetry?: () => void
}) {
  const { t } = useTranslation()
  return (
    <ChunkErrorBoundaryInner
      resetKey={resetKey}
      onError={onError}
      onRetry={onRetry}
      title={t('common.errorTitle')}
      message={t('common.errorMessage')}
      retryLabel={t('common.retry')}
    >
      <Suspense fallback={<RouteFallback />}>{children}</Suspense>
    </ChunkErrorBoundaryInner>
  )
}
