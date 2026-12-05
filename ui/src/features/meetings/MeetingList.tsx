import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import type { Job, Meeting, RecordingStatus } from '../../api/types'
import { Button } from '../../components/Button'
import { ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import { dayLabel, groupByDay } from '../../lib/dates'
import type { Filters } from '../../lib/filters'
import { useSpaceChoices } from '../../lib/spaces'
import { useToday } from '../../lib/useToday'
import { usePendingDeletesState } from '../meeting/pendingDeletesContext'
import { MeetingItem } from './MeetingItem'
import styles from './MeetingList.module.css'

interface Props {
  meetings: UseQueryResult<Meeting[]>
  archivedCount: number
  onShowArchived: () => void
  filters: Filters
  liveJobs: Map<number, Job>
  recording: RecordingStatus | undefined
  selectedId: number | null
  onSelect: (id: number) => void
}

export function MeetingList({ meetings, archivedCount, onShowArchived, filters, liveJobs, recording, selectedId, onSelect }: Props) {
  const listRef = useRef<HTMLDivElement>(null)
  const spaces = useSpaceChoices()
  const spaceName = filters.space === 'all' ? null : spaces.nameOf(filters.space)
  const title = spaceName == null ? (filters.archived ? 'Archived meetings' : 'All meetings') : filters.archived ? `Archived ${spaceName} meetings` : spaceName
  const { pending } = usePendingDeletesState()
  const shown = useMemo(
    () => (meetings.data ?? []).filter((m) => !pending.some((p) => p.id === m.id)),
    [meetings.data, pending],
  )
  const groups = useMemo(() => groupByDay(shown, (m) => new Date(m.started_at)), [shown])
  const now = useToday()
  const updating = meetings.isPlaceholderData
  const filtered = filters.space !== 'all' || filters.tagId != null || filters.archived
  const [focusedId, setFocusedId] = useState<number | null>(null)
  const tabStop = [focusedId, selectedId].find((id) => id != null && shown.some((m) => m.id === id)) ?? groups[0]?.items[0]?.id

  // Up, Down, Home and End move between meetings, like a list in a mail client.
  const onKeyDown = (event: KeyboardEvent) => {
    const items = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-meeting]') ?? [])]
    const index = items.findIndex((el) => el === document.activeElement)
    if (index < 0) return
    const target = {
      ArrowDown: Math.min(items.length - 1, index + 1),
      ArrowUp: Math.max(0, index - 1),
      Home: 0,
      End: items.length - 1,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    items[target]?.focus()
  }

  return (
    <section className={styles.list} aria-labelledby="list-title">
      <h1 id="list-title" className="visually-hidden">
        {title}
      </h1>
      <div className={cx(styles.scroll, updating && styles.updating)} ref={listRef} onKeyDown={onKeyDown} aria-busy={updating}>
        {meetings.isPending && <Loading label="Loading meetings" />}
        {meetings.isError && !meetings.data && (
          <ErrorState title="Meetings could not be loaded" error={meetings.error} onRetry={() => void meetings.refetch()} />
        )}
        {meetings.data && shown.length === 0 && filtered && (
          <p className={styles.empty}>
            {filters.archived && filters.space === 'all' && filters.tagId == null ? 'No archived meetings.' : 'No meetings match this filter.'}
          </p>
        )}
        {meetings.data && shown.length === 0 && !filtered && archivedCount > 0 && (
          <div className={styles.empty}>
            <p className={styles.emptyText}>
              {archivedCount === 1 ? '1 archived meeting.' : `${archivedCount} archived meetings.`} Archived meetings are
              not in this list.
            </p>
            <Button size="sm" variant="ghost" onClick={onShowArchived}>
              Show archived meetings
            </Button>
          </div>
        )}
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
                    spaceName={filters.space === 'all' && meeting.space !== spaces.defaultKey ? spaces.nameOf(meeting.space) : null}
                    tabStop={meeting.id === tabStop}
                    onSelect={() => onSelect(meeting.id)}
                    onFocus={() => setFocusedId(meeting.id)}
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
