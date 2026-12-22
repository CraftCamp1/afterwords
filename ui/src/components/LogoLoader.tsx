import styles from './LogoLoader.module.css'

/** The logo as the wait sign: the sound moves, and the lines of text fill in one after another. */
export function LogoLoader({ label, showLabel = false }: { label: string; showLabel?: boolean }) {
  return (
    <div className={styles.loader} role="status">
      <svg className={styles.mark} viewBox="0 0 32 32" aria-hidden="true">
        <g className={styles.sound} fill="var(--accent)">
          <rect x="5" y="13" width="2" height="6" rx="1" />
          <rect x="9" y="10" width="2" height="12" rx="1" />
          <rect x="13" y="7" width="2" height="18" rx="1" />
          <rect x="17" y="11" width="2" height="10" rx="1" />
        </g>
        <g className={styles.lines} fill="currentColor">
          <rect x="21" y="11" width="7" height="2" rx="1" />
          <rect x="21" y="15" width="7" height="2" rx="1" />
          <rect x="21" y="19" width="5" height="2" rx="1" />
        </g>
      </svg>
      <span className={showLabel ? styles.label : 'visually-hidden'}>{label}</span>
    </div>
  )
}
