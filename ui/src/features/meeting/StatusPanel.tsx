import { useState } from 'react'
import { errorText } from '../../api/errors'
import { useRedoSummary, useRetryMeeting } from '../../api/queries'
import type { EngineName, Meeting, RecordingStatus } from '../../api/types'
import { Button } from '../../components/Button'
import { CloudNotice } from '../../components/CloudNotice'
import { EngineSelect } from '../../components/EngineSelect'
import { Icon } from '../../components/Icon'
import { ProgressBar } from '../../components/ProgressBar'
import { cx } from '../../lib/cx'
import { formatClock } from '../../lib/format'
import type { MeetingState } from '../../lib/status'
import styles from './StatusPanel.module.css'

interface Props {
  meeting: Meeting
  state: MeetingState
  recording: RecordingStatus | undefined
}

export function StatusPanel({ meeting, state, recording }: Props) {
  switch (state.kind) {
    case 'done':
      return null
    case 'recording':
      return (
        <section className={cx(styles.panel, styles.recording)} aria-label="Status">
          <span className={styles.recDot} aria-hidden="true" />
          <div>
            <p className={styles.heading}>
              {recording?.state === 'paused' ? 'Paused' : 'Recording now'}
              {recording && <span className={cx(styles.clock, 'num')}>{formatClock(recording.elapsed_ms)}</span>}
            </p>
            <p className={styles.text}>Your notes are saved as you type and go into the summary.</p>
          </div>
        </section>
      )
    case 'queued':
      return (
        <section className={styles.panel} aria-label="Status">
          <div>
            <p className={styles.heading}>
              {state.redo ? 'Summary redo queued' : state.labels ? 'Speaker labels queued' : 'Queued for processing'}
            </p>
            <p className={styles.text}>It starts when the meeting ahead of it is done.</p>
          </div>
        </section>
      )
    case 'processing':
      return (
        <section className={styles.panel} aria-label="Status">
          <div className={styles.grow}>
            <p className={styles.heading}>
              {state.redo ? 'Redoing the summary' : state.labels ? `Adding speaker labels: ${state.step.toLowerCase()}` : state.step}
              <span className={cx(styles.detail, 'num')}>{state.detail}</span>
            </p>
            <ProgressBar value={state.progress} label="Processing progress" />
            <p className={styles.text}>
              {state.redo
                ? 'The current summary stays until the new one is ready.'
                : state.labels
                  ? 'The transcript and summary stay readable meanwhile. Speaker labels run on this PC and take a while.'
                  : 'The transcript appears when transcription is done, the summary after that.'}
            </p>
          </div>
        </section>
      )
    case 'failed':
      return <Failed meetingId={meeting.id} state={state} />
  }
}

function Failed({ meetingId, state }: { meetingId: number; state: Extract<MeetingState, { kind: 'failed' }> }) {
  return (
    <section className={cx(styles.panel, styles.failed)} aria-label="Status">
      <div className={styles.grow}>
        <p className={styles.heading}>
          {state.redo
            ? 'The summary redo failed'
            : state.labels
              ? 'Adding speaker labels failed'
              : `Processing stopped${state.step ? ` at ${state.step.toLowerCase()}` : ''}`}
        </p>
        <p className={styles.error}>{state.error}</p>
        {state.redo ? <TryRedoAgain meetingId={meetingId} failedEngine={state.engine} /> : <Retry meetingId={meetingId} engine={state.engine} />}
      </div>
    </section>
  )
}

function Retry({ meetingId, engine }: { meetingId: number; engine: EngineName }) {
  const retry = useRetryMeeting(meetingId)
  return (
    <>
      <p className={styles.text}>Retry runs it again from the step that failed, with the same engine.</p>
      <div className={styles.actions}>
        <Button icon={<Icon name="retry" />} onClick={() => retry.mutate()} disabled={retry.isPending}>
          {retry.isPending ? 'Retrying…' : 'Retry'}
        </Button>
      </div>
      <CloudNotice engine={engine} compact />
      {retry.error && <p className={styles.error}>{errorText(retry.error)}</p>}
    </>
  )
}

/** A failed redo is not retried as it was: the engine may be the reason, so it can be changed. */
function TryRedoAgain({ meetingId, failedEngine }: { meetingId: number; failedEngine: EngineName }) {
  const redo = useRedoSummary(meetingId)
  const [picked, setPicked] = useState<EngineName | null>(null)
  const engine = picked ?? failedEngine
  return (
    <>
      <p className={styles.text}>The earlier summary is kept. Try again, with another engine if that one is not ready.</p>
      <div className={styles.actions}>
        <EngineSelect value={engine} onChange={setPicked} ariaLabel="Engine for the new try" />
        <Button icon={<Icon name="retry" />} onClick={() => redo.mutate(engine)} disabled={redo.isPending}>
          {redo.isPending ? 'Queuing…' : 'Try again'}
        </Button>
      </div>
      <CloudNotice engine={engine} compact />
      {redo.error && <p className={styles.error}>{errorText(redo.error)}</p>}
    </>
  )
}
