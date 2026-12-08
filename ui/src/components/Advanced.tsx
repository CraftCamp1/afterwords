import { useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import styles from './Advanced.module.css'

/** Settings most people never touch, folded away until asked for. */
export function Advanced({ children, open }: { children: ReactNode; open?: boolean }) {
  // Only where it starts: a later change of `open` would fold it away under the field in use.
  const [startOpen] = useState(open)
  return (
    <details className={styles.advanced} open={startOpen}>
      <summary className={styles.summary}>
        <span className={styles.chevron} aria-hidden="true">
          <Icon name="chevron" />
        </span>
        Advanced
      </summary>
      <div className={styles.body}>{children}</div>
    </details>
  )
}
