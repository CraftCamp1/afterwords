import type { ReactNode } from 'react'
import { errorText } from '../api/errors'
import { cx } from '../lib/cx'
import { Button } from './Button'
import styles from './States.module.css'

/** `flush` drops the side padding, for use inside content that is already padded. */
export function EmptyState({ title, children, flush }: { title: string; children?: ReactNode; flush?: boolean }) {
  return (
    <div className={cx(styles.empty, flush && styles.flush)}>
      <p className={styles.title}>{title}</p>
      {children && <div className={styles.text}>{children}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry, title = 'Could not load this' }: { error: unknown; onRetry?: () => void; title?: string }) {
  return (
    <div className={styles.empty} role="alert">
      <p className={styles.title}>{title}</p>
      <p className={styles.text}>{errorText(error)}</p>
      {onRetry && (
        <Button size="sm" onClick={onRetry} className={styles.action}>
          Try again
        </Button>
      )}
    </div>
  )
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className={styles.loading} role="status">
      <span className={styles.bar} />
      <span className={styles.bar} />
      <span className={styles.barShort} />
      <span className="visually-hidden">{label}</span>
    </div>
  )
}
