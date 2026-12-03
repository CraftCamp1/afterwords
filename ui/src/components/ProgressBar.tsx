import { cx } from '../lib/cx'
import styles from './ProgressBar.module.css'

/** `working`: the current step has no measurable progress, so the bar holds and pulses instead. */
export function ProgressBar({ value, label, working = false }: { value: number; label: string; working?: boolean }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <div
      className={cx(styles.track, working && styles.working)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div className={styles.fill} style={{ width: `${percent}%` }} />
    </div>
  )
}
