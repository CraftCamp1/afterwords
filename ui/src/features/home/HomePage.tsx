import { useActionItems, useMeetings, usePendingDecisions } from '../../api/queries'
import type { MeetingsQuery } from '../../api/types'
import button from '../../components/Button.module.css'
import { formatDay, groupItems, ownerOf, setDate } from '../../lib/actionItems'
import { cx } from '../../lib/cx'
import type { SpaceFilter } from '../../lib/filters'
import { formatDateTime } from '../../lib/format'
import { useToday } from '../../lib/useToday'
import { usePendingDeletesState } from '../meeting/pendingDeletesContext'
import styles from './Home.module.css'

const MEETINGS = 4
const ITEMS = 5

interface Props {
  /** The meeting list's own query, so the page follows its space and filters. */
  query: MeetingsQuery
  space: SpaceFilter
}

/** What shows before a meeting is picked: the latest meetings and the action items that wait. */
export function HomePage({ query, space }: Props) {
  const today = useToday()
  const { pending } = usePendingDeletesState()
  const meetings = (useMeetings(query).data ?? []).filter((m) => !pending.some((p) => p.id === m.id))
  const items = useActionItems(space === 'all' ? {} : { space }).data ?? []
  const open = groupItems(items, today)
    .filter((g) => g.key !== 'done')
    .flatMap((g) => g.items)
  // Only for meetings in the list, so the section follows its space and filters.
  const decisions = (usePendingDecisions().data ?? []).filter((d) => meetings.some((m) => m.id === d.meeting_id))

  return (
    <section className={styles.home} aria-label="Start">
      <h1 className={styles.title}>{today.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
      <div className={styles.columns}>
        {meetings.length > 0 && (
          <section aria-labelledby="home-meetings">
            <h2 id="home-meetings" className={styles.heading}>
              Latest meetings
            </h2>
            <ul className={styles.list}>
              {meetings.slice(0, MEETINGS).map((m) => (
                <li key={m.id}>
                  <a className={styles.row} href={`#/meetings/${String(m.id)}`}>
                    <span className={styles.main}>{m.title}</span>
                    <span className={styles.meta}>{formatDateTime(new Date(m.started_at))}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {open.length > 0 && (
          <section aria-labelledby="home-items">
            <h2 id="home-items" className={styles.heading}>
              Open action items
            </h2>
            <ul className={styles.list}>
              {open.slice(0, ITEMS).map((item) => (
                <li key={item.id}>
                  <a className={styles.row} href={`#/meetings/${String(item.meeting_id)}`}>
                    <span className={styles.main}>{item.task}</span>
                    <span className={styles.meta}>{[ownerOf(item), setDate(item) ? formatDay(setDate(item) ?? '') : null, item.meeting_title].filter(Boolean).join(' · ')}</span>
                  </a>
                </li>
              ))}
            </ul>
            {open.length > ITEMS && (
              <a className={cx(button.button, button.secondary, button.sm, styles.more)} href="#/action-items">
                All {open.length} open action items
              </a>
            )}
          </section>
        )}
        {decisions.length > 0 && (
          <section aria-labelledby="home-decisions">
            <h2 id="home-decisions" className={styles.heading}>
              Decisions to go through
            </h2>
            <ul className={styles.list}>
              {decisions.slice(0, MEETINGS).map((d) => (
                <li key={d.meeting_id}>
                  <a className={styles.row} href={`#/meetings/${String(d.meeting_id)}?tab=decisions`}>
                    <span className={styles.main}>{d.title}</span>
                    <span className={styles.meta}>
                      {d.count} found{d.series_id == null ? ' · no series yet' : ''}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  )
}
