import type { Job, Meeting } from '../../api/types'
import { ProgressBar } from '../../components/ProgressBar'
import { cx } from '../../lib/cx'
import { formatLength, formatTime, tagText } from '../../lib/format'
import { meetingState, workingText, type MeetingState } from '../../lib/status'
import styles from './MeetingItem.module.css'

interface Props {
  meeting: Meeting
  liveJob: Job | undefined
  paused: boolean
  selected: boolean
  showSpace: boolean
  /** The list is one Tab stop; only this row is reachable with Tab. */
  tabStop: boolean
  onSelect: () => void
  onFocus: () => void
}

export function MeetingItem({ meeting, liveJob, paused, selected, showSpace, tabStop, onSelect, onFocus }: Props) {
  const state = meetingState(meeting, liveJob)
  const tags = tagText(meeting.tags)
  return (
    <button
      type="button"
      data-meeting={meeting.id}
      className={cx(styles.item, selected && styles.selected, 'press')}
      aria-current={selected ? 'true' : undefined}
      tabIndex={tabStop ? 0 : -1}
      onClick={onSelect}
      onFocus={onFocus}
    >
      <span className={styles.title}>{meeting.title}</span>
      <span className={cx(styles.meta, 'num')}>
        <span>{formatTime(new Date(meeting.started_at))}</span>
        {!meeting.recorded ? <span>No recording</span> : meeting.duration_ms != null && <span>{formatLength(meeting.duration_ms)}</span>}
        {showSpace && meeting.space === 'personal' && <span>Personal</span>}
        {tags && <span className={styles.tags}>{tags}</span>}
      </span>
      <Status state={state} paused={paused} />
    </button>
  )
}

function Status({ state, paused }: { state: MeetingState; paused: boolean }) {
  switch (state.kind) {
    case 'done':
      return null
    case 'recording':
      return (
        <span className={cx(styles.status, styles.strong)}>
          <span className={cx(styles.dot, paused ? styles.dotMuted : styles.dotLive)} aria-hidden="true" />
          {paused ? 'Paused' : 'Recording'}
        </span>
      )
    case 'queued':
      return (
        <span className={styles.status}>
          <span className={cx(styles.dot, styles.dotMuted)} aria-hidden="true" />
          {state.redo ? 'Summary redo queued' : state.labels ? 'Speaker labels queued' : 'Queued'}
        </span>
      )
    case 'comparing':
      return (
        <span className={styles.status}>
          <span className={cx(styles.dot, state.queued ? styles.dotMuted : styles.dotAccent)} aria-hidden="true" />
          {state.queued ? 'Comparison queued' : 'Comparing notes'}
        </span>
      )
    case 'processing':
      return (
        <span className={styles.status}>
          <span className={cx(styles.dot, styles.dotAccent)} aria-hidden="true" />
          <span>{workingText(state.redo ? 'Redoing summary' : state.listStep, '', state.measured)}</span>
          <span className={styles.progress}>
            <ProgressBar value={state.progress} label={`${state.listStep} progress`} working={!state.measured} />
          </span>
          {state.percent && <span className="num">{state.percent}</span>}
        </span>
      )
    case 'failed':
      return (
        <span className={cx(styles.status, styles.strong)}>
          <span className={cx(styles.dot, styles.dotWarm)} aria-hidden="true" />
          {state.summary
            ? 'Summary failed, retry'
            : state.labels
              ? 'Speaker labels failed'
              : `Failed${state.step ? ` at ${state.step.toLowerCase()}` : ''}`}
        </span>
      )
  }
}
