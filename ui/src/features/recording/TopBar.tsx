import { useEffect, useState } from 'react'
import { useRecordingControls, type Live } from '../../api/queries'
import { errorText } from '../../api/errors'
import type { RecordingStatus } from '../../api/types'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { formatClock, formatTime } from '../../lib/format'
import { cx } from '../../lib/cx'
import { NewRecordingDialog } from './NewRecordingDialog'
import styles from './TopBar.module.css'

interface Props {
  live: Live
  onOpenMeeting: (id: number) => void
}

type Kind = 'connecting' | 'unknown' | 'idle' | 'recording' | 'paused'

export function TopBar({ live, onOpenMeeting }: Props) {
  const recording = live.snapshot?.recording
  const wasRecording = recording?.active === true && recording.state !== 'stopped'
  const kind: Kind =
    live.link === 'connecting' ? 'connecting'
    : live.link !== 'fresh' ? 'unknown'
    : !wasRecording ? 'idle'
    : recording.state === 'paused' ? 'paused'
    : 'recording'
  const announcement = useAnnouncement(kind)
  useWindowTitle(kind, wasRecording)
  return (
    <header className={cx(styles.bar, (kind === 'recording' || kind === 'paused') && styles.live, kind === 'paused' && styles.paused)}>
      {(kind === 'recording' || kind === 'paused') && recording ? (
        <RecordingControls recording={recording} onOpenMeeting={onOpenMeeting} />
      ) : (
        <IdleBar live={live} kind={kind} wasRecording={wasRecording} onOpenMeeting={onOpenMeeting} />
      )}
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
    </header>
  )
}

function IdleBar({
  live,
  kind,
  wasRecording,
  onOpenMeeting,
}: Props & { kind: Kind; wasRecording: boolean }) {
  const [open, setOpen] = useState(false)
  const jobs = live.snapshot?.jobs ?? []
  const running = jobs.filter((j) => j.state === 'running').length
  const queued = jobs.filter((j) => j.state === 'queued').length
  const lastMeeting = wasRecording ? live.snapshot?.recording.meeting_id : null
  return (
    <>
      <span className={styles.brand}>Meeting notes</span>
      <span className={styles.status}>
        {kind === 'connecting' && 'Connecting to the service…'}
        {kind === 'unknown' && (
          <span className={styles.offline} title={live.error ? errorText(live.error) : undefined}>
            <span className={styles.offlineDot} aria-hidden="true" />
            Recording state unknown: the service is not reachable.
            {wasRecording && live.heardAt != null && ` It was recording when last heard from, at ${formatTime(new Date(live.heardAt))}.`}
          </span>
        )}
        {kind === 'idle' && (
          <>
            <span className={styles.idleDot} aria-hidden="true" />
            Not recording
            {running + queued > 0 && (
              <span className={styles.jobs}>
                {running > 0 && `${running} processing`}
                {running > 0 && queued > 0 && ', '}
                {queued > 0 && `${queued} queued`}
              </span>
            )}
          </>
        )}
      </span>
      {lastMeeting != null && (
        <button type="button" className={styles.openLink} onClick={() => onOpenMeeting(lastMeeting)}>
          Open notes
        </button>
      )}
      <Button variant="primary" icon={<Icon name="record" />} onClick={() => setOpen(true)} disabled={kind !== 'idle'}>
        New recording
      </Button>
      <NewRecordingDialog
        open={open}
        onClose={() => setOpen(false)}
        onStarted={(id) => {
          setOpen(false)
          if (id != null) onOpenMeeting(id)
        }}
      />
    </>
  )
}

const ANNOUNCE: Partial<Record<Kind, string>> = {
  recording: 'Recording started',
  paused: 'Recording paused',
  idle: 'Recording stopped',
  unknown: 'Recording state unknown',
}

/** Text for the live region: said once per change, and not for the first answer after start. */
function useAnnouncement(kind: Kind): string {
  const [previous, setPrevious] = useState(kind)
  const [message, setMessage] = useState('')
  if (kind !== previous) {
    setPrevious(kind)
    const next =
      previous === 'connecting' ? ''
      : previous === 'paused' && kind === 'recording' ? 'Recording resumed'
      : previous === 'unknown' && kind === 'idle' ? 'The service answers again. Not recording'
      : (ANNOUNCE[kind] ?? '')
    setMessage(next)
  }
  return message
}

function RecordingControls({
  recording,
  onOpenMeeting,
}: {
  recording: RecordingStatus
  onOpenMeeting: (id: number) => void
}) {
  const { pause, resume, stop } = useRecordingControls()
  const paused = recording.state === 'paused'
  const meetingId = recording.meeting_id
  const busy = pause.isPending || resume.isPending || stop.isPending
  const error = pause.error ?? resume.error ?? stop.error
  return (
    <>
      <span className={styles.liveState}>
        <span className={cx(styles.recDot, paused && styles.recDotPaused)} aria-hidden="true" />
        {paused ? 'Paused' : 'Recording'}
      </span>
      <span className={cx(styles.clock, 'num')} aria-label={`Elapsed ${formatClock(recording.elapsed_ms)}`}>
        {formatClock(recording.elapsed_ms)}
      </span>
      <span className={styles.sources}>
        <Source icon="mic" label="Microphone" on={recording.mic_active} />
        <Source icon="speaker" label="Computer audio" on={recording.system_active} />
      </span>
      {meetingId != null && (
        <button type="button" className={styles.openLink} onClick={() => onOpenMeeting(meetingId)}>
          Open notes
        </button>
      )}
      <span className={styles.spacer} />
      {error && <span className={styles.error}>{errorText(error)}</span>}
      {paused ? (
        <Button variant="onRecord" icon={<Icon name="play" />} onClick={() => resume.mutate()} disabled={busy}>
          Resume
        </Button>
      ) : (
        <Button variant="onRecord" icon={<Icon name="pause" />} onClick={() => pause.mutate()} disabled={busy}>
          Pause
        </Button>
      )}
      <Button variant="onRecord" icon={<Icon name="stop" />} onClick={() => stop.mutate()} disabled={busy}>
        Stop
      </Button>
    </>
  )
}

function Source({ icon, label, on }: { icon: 'mic' | 'speaker'; label: string; on: boolean }) {
  return (
    <span className={cx(styles.source, !on && styles.sourceOff)}>
      <Icon name={icon} size={15} />
      {label}
      <span className="visually-hidden">{on ? ' on' : ' off'}</span>
    </span>
  )
}

/** The window title says so too, so the recording shows in the taskbar. */
function useWindowTitle(kind: Kind, wasRecording: boolean) {
  useEffect(() => {
    const base = 'Meeting notes'
    document.title =
      kind === 'paused' ? `Paused: ${base}`
      : kind === 'recording' ? `● Recording: ${base}`
      : kind === 'unknown' && wasRecording ? `Recording state unknown: ${base}`
      : base
  }, [kind, wasRecording])
}
