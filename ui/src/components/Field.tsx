import { useId, type ReactNode } from 'react'
import styles from './Field.module.css'

interface Props {
  label: string
  hint?: ReactNode
  children: (id: string, describedBy: string | undefined) => ReactNode
}

export function Field({ label, hint, children }: Props) {
  const id = useId()
  const hintId = hint ? `${id}-hint` : undefined
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {children(id, hintId)}
      {hint && (
        <div id={hintId} className={styles.hint}>
          {hint}
        </div>
      )}
    </div>
  )
}
