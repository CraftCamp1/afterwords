import { useMemo, useRef, type KeyboardEvent } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import type { Job, Meeting, RecordingStatus } from '../../api/types'
import { ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import { dayLabel, groupByDay } from '../../lib/dates'
import type { Filters } from '../../lib/filters'
import { useToday } from '../../lib/useToday'
import { usePendingDeletesState } from '../meeting/pendingDeletesContext'
import { MeetingItem } from './MeetingItem'
import styles from './MeetingList.module.css'

interface Props {
  meetings: UseQueryResult<Meeting[]>
  filters: Filters
  liveJobs: Map<number, Job>
  recording: RecordingStatus | undefined
  selectedId: number | null
  onSelect: (id: number) => void
}

const SPACE_TITLE = { all: 'All meetings', work: 'Work', personal: 'Personal' } as const

export function MeetingList({ meetings, filters, liveJobs, recording, selectedId, onSelect }: Props) {
  const listRef = useRef<HTMLDivElement>(null)
  const { pending } = usePendingDeletesState()
  const shown = useMemo(
    () => (meetings.data ?? []).filter((m) => !pending.some((p) => p.id === m.id)),
    [meetings.data, pending],
  )
  const groups = useMemo(() => groupByDay(shown, (m) => new Date(m.started_at)), [shown])
  const now = useToday()
  const updating = meetings.isPlaceholderData
  const filtered = filters.space !== 'all' || filters.tagId != null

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
    <section className={styles.list} aria-labelledby="list-title">
      <h1 id="list-title" className="visually-hidden">
        {SPACE_TITLE[filters.space]}
      </h1>
      <div className={cx(styles.scroll, updating && styles.updating)} ref={listRef} onKeyDown={onKeyDown} aria-busy={updating}>
        {meetings.isPending && <Loading label="Loading meetings" />}
        {meetings.isError && !meetings.data && (
          <ErrorState title="Meetings could not be loaded" error={meetings.error} onRetry={() => void meetings.refetch()} />
        )}
        {meetings.data && shown.length === 0 && filtered && <p className={styles.empty}>No meetings match this filter.</p>}
        {groups.map((group) => (
          <section key={group.key} data-day={group.key} className={styles.day} aria-labelledby={`day-${group.key}`}>
            <h2 id={`day-${group.key}`} className={styles.dayHeading}>
              {dayLabel(group.key, now)}
            </h2>
            <ul className={styles.items}>
              {group.items.map((meeting) => (
                <li key={meeting.id}>
                  <MeetingItem
                    meeting={meeting}
                    liveJob={liveJobs.get(meeting.id)}
                    paused={recording?.meeting_id === meeting.id && recording.state === 'paused'}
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
