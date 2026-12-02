import styles from './TagDot.module.css'

export function TagDot({ color }: { color: string | null }) {
  return (
    <span
      className={styles.dot}
      style={color ? { background: color } : undefined}
      data-empty={color ? undefined : true}
      aria-hidden="true"
    />
  )
}
