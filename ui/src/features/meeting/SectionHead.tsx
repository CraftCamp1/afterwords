import type { ReactNode } from 'react'
import { cx } from '../../lib/cx'
import styles from './SectionHead.module.css'

interface Props {
  title: string
  titleId?: string
  /** The text opens with its own heading, so this one is only read out. */
  quietTitle?: boolean
  /** When it was written, versions and edit, at the top right. */
  children?: ReactNode
}

/** A summary's title with what is known about it on the same line, to the right. */
export function SectionHead({ title, titleId, quietTitle, children }: Props) {
  return (
    <div className={cx(styles.head, quietTitle && styles.quiet)}>
      {/* Not a heading when hidden: the text's own heading is the one in the outline. */}
      {quietTitle ? (
        <span id={titleId} className="visually-hidden">
          {title}
        </span>
      ) : (
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
      )}
      {children && <div className={styles.meta}>{children}</div>}
    </div>
  )
}
