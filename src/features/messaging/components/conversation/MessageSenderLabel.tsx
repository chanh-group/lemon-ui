/** A group sender heading belongs to the row, not to the bubble's intrinsic width. */
export function MessageSenderLabel({ name }: { name: string }) {
  return (
    <div className="mb-1 min-w-0 pl-9.5">
      <p
        className="truncate px-3 text-[11px] leading-4 font-medium text-muted-foreground"
        title={name}
      >
        {name}
      </p>
    </div>
  )
}
