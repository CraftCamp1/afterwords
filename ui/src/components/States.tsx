import { errorText } from '../api/errors'
import { Button } from './Button'
import styles from './States.module.css'

export function ErrorState({ error, onRetry, title = 'Could not load this' }: { error: unknown; onRetry?: () => void; title?: string }) {
  return (
    <div className={styles.empty} role="alert">
      <p className={styles.title}>{title}</p>
      <p className={styles.text}>{errorText(error)}</p>
      {onRetry && (
        <Button size="sm" variant="accent" onClick={onRetry} className={styles.action}>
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
