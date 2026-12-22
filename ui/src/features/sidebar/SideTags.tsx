import { useId, useState, type ReactNode } from 'react'
import type { Tag } from '../../api/types'
import { Icon } from '../../components/Icon'
import { cx } from '../../lib/cx'
import { tagColor } from '../../lib/tagColor'
import styles from './Sidebar.module.css'

const SHOWN = 4
const FOLDED_KEY = 'meetingnotes.tagsFolded'

function readFolded() {
  try {
    return localStorage.getItem(FOLDED_KEY) === '1'
  } catch {
    return false
  }
}

interface Props {
  tags: Tag[]
  /** Meetings per tag id in the list as it is without a tag filter. */
  counts: Map<number, number>
  activeId: number | null
  onPick: (tagId: number | null) => void
  /** Shown over the tags, and not at all when there are none. */
  before?: ReactNode
}

/** The tags in use, most used first. A click shows only that tag's meetings; a second click shows all again. */
export function SideTags({ tags, counts, activeId, onPick, before }: Props) {
  const [all, setAll] = useState(false)
  const [folded, setFolded] = useState(readFolded)
  const headingId = useId()
  const count = (tag: Tag) => counts.get(tag.id) ?? 0
  const used = tags
    .filter((t) => count(t) > 0 || t.id === activeId)
    .sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name))
  if (used.length === 0) return null
  const top = used.slice(0, SHOWN)
  const active = used.find((t) => t.id === activeId)
  // Folded, the tag the list is filtered on still shows, so the filter can be seen and taken off.
  const shown = folded ? (active ? [active] : []) : all ? used : active && !top.includes(active) ? [...top, active] : top

  return (
    <>
      {before}
      <section className={styles.tags} aria-labelledby={headingId}>
        <h2 id={headingId} className={cx(styles.listTitle, styles.tagsTitle)}>
          <button
            type="button"
            className={styles.tagsFold}
            aria-expanded={!folded}
            onClick={() => {
              try {
                localStorage.setItem(FOLDED_KEY, folded ? '0' : '1')
              } catch {
                // Folded until the app closes.
              }
              setFolded(!folded)
            }}
          >
            Tags
            <Icon name="chevron" size={12} />
          </button>
        </h2>
        <div className={styles.tagRows}>
          {shown.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className={cx(styles.tagRow, tag.id === activeId && styles.tagRowOn, 'press')}
              aria-pressed={tag.id === activeId}
              onClick={() => onPick(tag.id === activeId ? null : tag.id)}
            >
              <span className={styles.tagName}>
                <span className={styles.tagDot} style={{ background: tagColor(tag) }} aria-hidden="true" />
                <span className={styles.tagText}>{tag.name}</span>
              </span>{' '}
              <span className={styles.navCount}>
                {count(tag)} <span className="visually-hidden">{count(tag) === 1 ? 'meeting' : 'meetings'}</span>
              </span>
            </button>
          ))}
        </div>
        {!folded && (used.length > shown.length || all) ? (
          <button type="button" className={cx(styles.tagsMore, 'press')} aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show fewer' : `Show all ${used.length}`}
          </button>
        ) : null}
      </section>
    </>
  )
}
