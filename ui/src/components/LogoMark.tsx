/** Sound that turns into lines of text. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <g fill="var(--accent)">
        <rect x="5" y="13" width="2" height="6" rx="1" />
        <rect x="9" y="10" width="2" height="12" rx="1" />
        <rect x="13" y="7" width="2" height="18" rx="1" />
        <rect x="17" y="11" width="2" height="10" rx="1" />
      </g>
      <g fill="currentColor">
        <rect x="21" y="11" width="7" height="2" rx="1" />
        <rect x="21" y="15" width="7" height="2" rx="1" opacity=".75" />
        <rect x="21" y="19" width="5" height="2" rx="1" opacity=".5" />
      </g>
    </svg>
  )
}
