import type { Job, Meeting } from '../../api/types'
import { ProgressBar } from '../../components/ProgressBar'
import { TagDot } from '../../components/TagDot'
import { cx } from '../../lib/cx'
import { formatLength, formatTime } from '../../lib/format'
import { meetingState } from '../../lib/status'
import styles from './MeetingItem.module.css'

const MAX_TAGS = 2

interface Props {
  meeting: Meeting
  liveJob: Job | undefined
  selected: boolean
  showSpace: boolean
  onSelect: () => void
}

export function MeetingItem({ meeting, liveJob, selected, showSpace, onSelect }: Props) {
  const state = meetingState(meeting, liveJob)
  const shownTags = meeting.tags.slice(0, MAX_TAGS)
  const moreTags = meeting.tags.length - shownTags.length
  return (
    <button
      type="button"
      data-meeting={meeting.id}
      className={cx(styles.item, selected && styles.selected)}
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
    >
      <span className={styles.title}>{meeting.title}</span>
      <span className={styles.meta}>
        <span className="num">{formatTime(new Date(meeting.started_at))}</span>
        {meeting.duration_ms != null && <span className="num">{formatLength(meeting.duration_ms)}</span>}
        {showSpace && meeting.space === 'personal' && <span>Personal</span>}
        {shownTags.length > 0 && (
          <span className={styles.tags}>
            {shownTags.map((tag) => (
              <span key={tag.id} className={styles.tag}>
                <TagDot color={tag.color} />
                {tag.name}
              </span>
            ))}
            {moreTags > 0 && <span className={styles.more}>+{moreTags}</span>}
          </span>
        )}
      </span>
      <Status state={state} />
    </button>
  )
}

function Status({ state }: { state: ReturnType<typeof meetingState> }) {
  switch (state.kind) {
    case 'done':
      return null
    case 'recording':
      return (
        <span className={cx(styles.status, styles.recording)}>
          <span className={styles.recDot} aria-hidden="true" />
          Recording now
        </span>
      )
    case 'queued':
      return <span className={styles.status}>{state.redo ? 'Summary redo queued' : 'Queued for processing'}</span>
    case 'processing':
      return (
        <span className={styles.progress}>
          <span className={styles.status}>
            <span className={styles.step}>{state.redo ? 'Redoing summary' : state.step}</span>
            <span className="num">{state.detail}</span>
          </span>
          <ProgressBar value={state.progress} label={`${state.step} progress`} />
        </span>
      )
    case 'failed':
      return (
        <span className={cx(styles.status, styles.failed)}>
          {state.redo ? 'Summary redo failed' : `Failed${state.step ? ` at ${state.step.toLowerCase()}` : ''}`}
        </span>
      )
  }
}
