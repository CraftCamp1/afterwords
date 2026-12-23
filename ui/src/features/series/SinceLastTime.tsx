import { useId, useState } from 'react'
import { useActionItems, useEarlierMeetings } from '../../api/queries'
import type { Meeting } from '../../api/types'
import { Icon } from '../../components/Icon'
import { formatDay, groupItems, isOverdue, isUnnamedVoice, ownerOf, setDate } from '../../lib/actionItems'
import { cx } from '../../lib/cx'
import { useToday } from '../../lib/useToday'
import controls from '../../styles/controls.module.css'
import { useTicks } from '../actionItems/useTicks'
import { usePendingDeletesState } from '../meeting/pendingDeletesContext'
import styles from './SinceLastTime.module.css'

/** More than this waits behind a button, so the meeting itself stays in view. */
const ITEMS = 5

const counted = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`

interface Props {
  meeting: Meeting
  /** Open before and during the meeting; once there is a summary, that comes first. */
  startOpen: boolean
}

/** What the earlier meetings in the series left: open action items, and decisions to go through. */
export function SinceLastTime({ meeting, startOpen }: Props) {
  const { pending } = usePendingDeletesState()
  const earlier = (useEarlierMeetings(meeting.id).data ?? []).filter((e) => !pending.some((p) => p.id === e.meeting_id))
  const all = useActionItems({}).data ?? []
  const ticks = useTicks(String(meeting.id))
  const today = useToday()
  const [open, setOpen] = useState(startOpen)
  const [showAll, setShowAll] = useState(false)
  const id = useId()

  const from = new Set(earlier.map((e) => e.meeting_id))
  // One ticked here stays in its place, so it can be unticked.
  const items = groupItems(
    all.filter((i) => from.has(i.meeting_id)),
    today,
    ticks.doneAs,
  )
    .filter((g) => g.key !== 'done')
    .flatMap((g) => g.items)
  const decisions = earlier.filter((e) => e.to_decide > 0)
  if (items.length === 0 && decisions.length === 0) return null

  const left = items.filter((i) => !i.done).length
  const toDecide = decisions.reduce((sum, e) => sum + e.to_decide, 0)
  const counts = [
    items.length > 0 ? (left > 0 ? counted(left, 'open item', 'open items') : 'all items done') : null,
    toDecide > 0 ? counted(toDecide, 'decision to go through', 'decisions to go through') : null,
  ].filter(Boolean)
  const shown = showAll ? items : items.slice(0, ITEMS)
  const day = (startedAt: string) =>
    new Date(startedAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

  return (
    <section className={styles.section} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.title}>
        <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen(!open)}>
          <span className={cx(styles.chevron, !open && styles.folded)} aria-hidden="true">
            <Icon name="chevron" size={12} />
          </span>
          Since last time
          <span className={cx(styles.count, 'num')}>{counts.join(' · ')}</span>
        </button>
      </h2>
      <div id={`${id}-body`} className={styles.body} hidden={!open}>
        {items.length > 0 && (
          <ul className={styles.list} aria-label="Open action items from earlier meetings">
            {shown.map((item) => {
              // A "Thursday" or a "Speaker 1" from another meeting says nothing here.
              const due = setDate(item)
              const owner = isUnnamedVoice(ownerOf(item)) ? '' : ownerOf(item)
              return (
                <li key={item.id} className={styles.item}>
                  <input
                    type="checkbox"
                    className={controls.check}
                    checked={item.done}
                    aria-label={`Done: ${item.task}`}
                    onChange={() => ticks.tick(item, !item.done)}
                  />
                  <span className={styles.text}>
                    <span className={cx(item.done && styles.done)}>{item.task}</span>
                    <span className={cx(styles.meta, 'num')}>
                      {owner && <span>{owner}</span>}
                      {due && <span className={cx(isOverdue(item, today) && styles.overdue)}>Due {formatDay(due)}</span>}
                      <a href={`#/meetings/${String(item.meeting_id)}`} title={item.meeting_title}>
                        From {day(item.meeting_started_at)}
                      </a>
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        {items.length > shown.length && (
          <button type="button" className={styles.more} onClick={() => setShowAll(true)}>
            Show all {items.length} items
          </button>
        )}
        {ticks.error && (
          <p className={styles.error} role="alert">
            {ticks.error}
          </p>
        )}
        {decisions.length > 0 && (
          <ul className={styles.list} aria-label="Decisions to go through in earlier meetings">
            {decisions.map((e) => (
              <li key={e.meeting_id}>
                <a className={styles.decision} href={`#/meetings/${String(e.meeting_id)}?tab=decisions`} title={e.title}>
                  Go through {counted(e.to_decide, 'decision', 'decisions')} from {day(e.started_at)}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
