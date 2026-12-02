import { useMemo, useRef, type KeyboardEvent } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { useTags } from '../../api/queries'
import type { Job, Meeting } from '../../api/types'
import { EmptyState, ErrorState, Loading } from '../../components/States'
import { dayLabel, findJumpTarget, groupByDay } from '../../lib/dates'
import { hasDateRange, NO_FILTERS, type Filters } from '../../lib/filters'
import { cx } from '../../lib/cx'
import { useToday } from '../../lib/useToday'
import { ListFilters } from './ListFilters'
import { MeetingItem } from './MeetingItem'
import styles from './MeetingList.module.css'

interface Props {
  meetings: UseQueryResult<Meeting[]>
  filters: Filters
  onFiltersChange: (filters: Filters) => void
  liveJobs: Map<number, Job>
  selectedId: number | null
  onSelect: (id: number) => void
}

const SPACE_TITLE = { all: 'All meetings', work: 'Work', personal: 'Personal' } as const

export function MeetingList({ meetings, filters, onFiltersChange, liveJobs, selectedId, onSelect }: Props) {
  const tags = useTags()
  const listRef = useRef<HTMLDivElement>(null)
  const groups = useMemo(() => groupByDay(meetings.data ?? [], (m) => new Date(m.started_at)), [meetings.data])
  const now = useToday()
  const updating = meetings.isPlaceholderData
  const activeTag = tags.data?.find((t) => t.id === filters.tagId)
  const filtered = filters !== NO_FILTERS && (filters.tagId != null || hasDateRange(filters))

  const jumpTo = (day: string) => {
    const target = findJumpTarget(
      groups.map((g) => g.key),
      day,
    )
    if (!target) return
    const section = listRef.current?.querySelector<HTMLElement>(`[data-day="${target}"]`)
    section?.scrollIntoView({ block: 'start' })
    section?.querySelector<HTMLButtonElement>('button[data-meeting]')?.focus({ preventScroll: true })
  }

  // Up and Down move between meetings, like a list in a mail client.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const items = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-meeting]') ?? [])]
    const index = items.findIndex((el) => el === document.activeElement)
    if (index < 0) return
    event.preventDefault()
    const next = items[event.key === 'ArrowDown' ? Math.min(items.length - 1, index + 1) : Math.max(0, index - 1)]
    next?.focus()
  }

  return (
    <section className={styles.column} aria-labelledby="list-title">
      <div className={styles.header}>
        <div className={styles.titleRow}>
          <h1 id="list-title" className={styles.title}>
            {SPACE_TITLE[filters.space]}
          </h1>
          {updating ? (
            <span className={styles.count}>Updating…</span>
          ) : (
            meetings.data && (
              <span className={cx(styles.count, 'num')}>
                {meetings.data.length} {meetings.data.length === 1 ? 'meeting' : 'meetings'}
              </span>
            )
          )}
        </div>
        <ListFilters filters={filters} onChange={onFiltersChange} activeTag={activeTag} onJump={jumpTo} />
      </div>

      <div className={cx(styles.scroll, updating && styles.updating)} ref={listRef} onKeyDown={onKeyDown} aria-busy={updating}>
        {meetings.isPending && <Loading label="Loading meetings" />}
        {meetings.isError && !meetings.data && (
          <ErrorState title="Meetings could not be loaded" error={meetings.error} onRetry={() => void meetings.refetch()} />
        )}
        {meetings.data?.length === 0 &&
          (filtered || filters.space !== 'all' ? (
            <EmptyState title="No meetings match">
              <p>Nothing in this space, tag or date range.</p>
            </EmptyState>
          ) : (
            <EmptyState title="No meetings yet">
              <p>Recordings appear here, grouped by day.</p>
            </EmptyState>
          ))}
        {groups.map((group) => (
          <section key={group.key} data-day={group.key} className={styles.day} aria-labelledby={`day-${group.key}`}>
            <h2 id={`day-${group.key}`} className={styles.dayHeading}>
              <span>{dayLabel(group.key, now)}</span>
              <span className={cx(styles.dayCount, 'num')}>{group.items.length}</span>
            </h2>
            <ul className={styles.items}>
              {group.items.map((meeting) => (
                <li key={meeting.id}>
                  <MeetingItem
                    meeting={meeting}
                    liveJob={liveJobs.get(meeting.id)}
                    selected={meeting.id === selectedId}
                    showSpace={filters.space === 'all'}
                    onSelect={() => onSelect(meeting.id)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  )
}
