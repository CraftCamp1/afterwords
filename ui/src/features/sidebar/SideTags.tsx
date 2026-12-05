import { useId, useState, type ReactNode } from 'react'
import type { Tag } from '../../api/types'
import { cx } from '../../lib/cx'
import styles from './Sidebar.module.css'

const SHOWN = 4

interface Props {
  tags: Tag[]
  /** Meetings per tag id in the list as it is without a tag filter. */
  counts: Map<number, number>
  activeId: number | null
  onPick: (tagId: number | null) => void
  /** Shown under the tags, and not at all when there are none. */
  after?: ReactNode
}

/** The tags in use, most used first. A click shows only that tag's meetings; a second click shows all again. */
export function SideTags({ tags, counts, activeId, onPick, after }: Props) {
  const [all, setAll] = useState(false)
  const headingId = useId()
  const count = (tag: Tag) => counts.get(tag.id) ?? 0
  const used = tags
    .filter((t) => count(t) > 0 || t.id === activeId)
    .sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name))
  if (used.length === 0) return null
  const top = used.slice(0, SHOWN)
  const active = used.find((t) => t.id === activeId)
  const shown = all ? used : active && !top.includes(active) ? [...top, active] : top

  return (
    <>
      <section className={styles.tags} aria-labelledby={headingId}>
        <h2 id={headingId} className={cx(styles.listTitle, styles.tagsTitle)}>
          Tags
        </h2>
        <div className={styles.tagRows}>
          {shown.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className={cx(styles.tagRow, tag.id === activeId && styles.tagRowOn, 'press')}
              aria-label={`${tag.name}, ${count(tag)} ${count(tag) === 1 ? 'meeting' : 'meetings'}`}
              aria-pressed={tag.id === activeId}
              onClick={() => onPick(tag.id === activeId ? null : tag.id)}
            >
              <span className={styles.tagName}>
                <span className={styles.tagDot} style={tag.color ? { background: tag.color } : undefined} aria-hidden="true" />
                <span className={styles.tagText}>{tag.name}</span>
              </span>
              <span className={styles.navCount}>{count(tag)}</span>
            </button>
          ))}
        </div>
        {used.length > shown.length || all ? (
          <button type="button" className={cx(styles.tagsMore, 'press')} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${used.length}`}
          </button>
        ) : null}
      </section>
      {after}
    </>
  )
}
