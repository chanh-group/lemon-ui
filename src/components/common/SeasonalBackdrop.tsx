type SeasonalBackdropProps = {
  surface: 'auth' | 'shell' | 'chat'
}

export function SeasonalBackdrop({ surface }: SeasonalBackdropProps) {
  return (
    <div aria-hidden="true" className="seasonal-backdrop" data-surface={surface}>
      {surface === 'auth' && (
        <>
          <span className="seasonal-backdrop__snow seasonal-backdrop__snow--near" />
          <span className="seasonal-backdrop__snow seasonal-backdrop__snow--far" />
          <svg
            className="seasonal-backdrop__gift"
            viewBox="0 0 32 32"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="4" y="11" width="24" height="6" rx="2" />
            <path d="M6 17v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-9M16 28V11m0 0c-4 0-8-1-8-4a3 3 0 0 1 3-3c3 0 5 4 5 7Zm0 0c4 0 8-1 8-4a3 3 0 0 0-3-3c-3 0-5 4-5 7Z" />
          </svg>
        </>
      )}
    </div>
  )
}
