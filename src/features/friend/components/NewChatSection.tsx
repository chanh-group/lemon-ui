import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

const SECTION_PAGE_SIZE = 5

/** Contacts and groups share disclosure, display limits and keyboard controls. */
export function NewChatSection<T extends { id: string }>({
  title,
  items,
  pending,
  error,
  emptyMessage,
  renderItem,
}: {
  title: string
  items: T[]
  pending: boolean
  error?: string
  emptyMessage: string
  renderItem: (item: T) => ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  const [open, setOpen] = useState(true)
  const [limit, setLimit] = useState(SECTION_PAGE_SIZE)
  const remaining = Math.max(0, items.length - limit)
  const Chevron = open ? ChevronDown : ChevronRight

  return (
    <section aria-labelledby={`${id}-heading`} className="pt-3">
      <h2 id={`${id}-heading`}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-content`}
          onClick={() => setOpen((value) => !value)}
          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold tracking-wide text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Chevron className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 uppercase">{title}</span>
          {!pending && !error && (
            <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] tabular-nums">
              {items.length}
            </span>
          )}
        </button>
      </h2>
      <div id={`${id}-content`} hidden={!open}>
        {pending ? (
          <p className="px-4 py-2 text-sm text-muted-foreground">{t('chat.pending')}</p>
        ) : error ? (
          <p className="px-4 py-2 text-sm text-destructive">{error}</p>
        ) : items.length === 0 ? (
          <p className="px-4 py-2 text-sm text-muted-foreground">{emptyMessage}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-0.5">
              {items.slice(0, limit).map((item) => (
                <li key={item.id}>{renderItem(item)}</li>
              ))}
            </ul>
            {(remaining > 0 || limit > SECTION_PAGE_SIZE) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
                {remaining > 0 && (
                  <button
                    type="button"
                    onClick={() => setLimit((value) => value + SECTION_PAGE_SIZE)}
                    className="rounded-lg px-2 py-1.5 text-xs font-medium text-brand-ink hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {t('chat.newChatShowMore', { count: remaining })}
                  </button>
                )}
                {limit > SECTION_PAGE_SIZE && (
                  <button
                    type="button"
                    onClick={() => setLimit(SECTION_PAGE_SIZE)}
                    className="rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {t('chat.newChatShowLess')}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  )
}
