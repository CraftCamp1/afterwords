import { useEffect, useState } from 'react'
import { useDevices, useRecordingControls, type Live } from '../../api/queries'
import { errorText } from '../../api/errors'
import { useRecordingLevels } from '../../api/levels'
import type { RecordingStatus, SourceLevel } from '../../api/types'
import { Icon } from '../../components/Icon'
import { APP_NAME } from '../../lib/appName'
import { cx } from '../../lib/cx'
import { barScales, noSignalText } from '../../lib/levels'
import { lowSpaceText, recordedTracks, saveProblemText } from '../../lib/status'
import { useMediaQuery } from '../../lib/useMediaQuery'
import { formatClock, formatTime } from '../../lib/format'
import styles from './RecordingPill.module.css'

interface Props {
  live: Live
  /** No meetings yet: the pill points at itself once. */
  firstRun: boolean
  onOpenSettings: (section: string) => void
  /** Starts with the defaults from the settings; the side menu starts one too. */
  onStart: () => void
  starting: boolean
  startError: unknown
}

type Kind = 'connecting' | 'unknown' | 'idle' | 'recording' | 'paused'

// Readings per second the meters show: about ten, or two without motion.
const LEVELS_MS = 100
const LEVELS_REDUCED_MS = 500

/** The one place on the page that starts, shows and stops a recording. */
export function RecordingPill({ live, firstRun, onOpenSettings, onStart, starting, startError }: Props) {
  const recording = live.snapshot?.recording
  const wasRecording = recording?.active === true && recording.state !== 'stopped'
  const kind: Kind =
    live.link === 'connecting' ? 'connecting'
    : live.link !== 'fresh' ? 'unknown'
    : !wasRecording ? 'idle'
    : recording.state === 'paused' ? 'paused'
    : 'recording'
  const devices = useDevices()
  const noMic = kind === 'idle' && devices.data?.available === false
  const announcement = useAnnouncement(kind)
  useWindowTitle(kind, wasRecording)
  const active = (kind === 'recording' || kind === 'paused') && recording

  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  // Paused, the pill makes room for the word; recording, it is as wide as what it holds.
  const width = active ? (kind === 'paused' ? 'wide' : 'fit') : noMic || kind === 'unknown' || kind === 'connecting' ? 'mid' : 'narrow'

  return (
    <div
      className={styles.dock}
      role="region"
      aria-label={kind === 'recording' && recording ? `Recorder: ${recordedTracks(recording).text}` : 'Recorder'}
    >
      <div
        // With reduced motion the width does not animate; a new pill fades in instead.
        key={reducedMotion ? width : undefined}
        className={cx(
          styles.pill,
          styles[width],
          !active && (kind !== 'idle' || noMic) && styles.quiet,
          firstRun && kind === 'idle' && !noMic && styles.hello,
        )}
      >
        {active ? (
          <LiveControls key={`live-${String(recording.meeting_id)}`} recording={recording} reducedMotion={reducedMotion} />
        ) : (
          <div key={`idle-${kind}-${String(noMic)}`} className={styles.content}>
            {kind === 'idle' && !noMic && (
              <button type="button" className={cx(styles.start, 'press')} onClick={onStart} disabled={starting}>
                <span className={styles.dot} aria-hidden="true" />
                {starting ? 'Starting…' : 'New recording'}
              </button>
            )}
            {noMic && (
              <button
                type="button"
                className={cx(styles.start, styles.muted, 'press')}
                title={devices.data?.reason ?? undefined}
                onClick={() => onOpenSettings('recording')}
              >
                Microphone not available
              </button>
            )}
            {kind === 'connecting' && <span className={styles.muted}>Connecting to the service…</span>}
            {kind === 'unknown' && (
              <span className={styles.muted} title={live.error ? errorText(live.error) : undefined}>
                Recording state unknown
                <span className="visually-hidden">
                  : the service is not reachable.
                  {wasRecording && live.heardAt != null && ` It was recording when last heard from, at ${formatTime(new Date(live.heardAt))}.`}
                </span>
              </span>
            )}
          </div>
        )}
      </div>
      {!active && startError != null && (
        <p className={styles.error} role="alert">
          {errorText(startError)}
        </p>
      )}
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
    </div>
  )
}

function LiveControls({ recording, reducedMotion }: { recording: RecordingStatus; reducedMotion: boolean }) {
  const { pause, resume, stop } = useRecordingControls()
  const paused = recording.state === 'paused'
  const busy = pause.isPending || resume.isPending || stop.isPending
  const error = pause.error ?? resume.error ?? stop.error
  const clock = formatClock(recording.elapsed_ms)
  const levels = useRecordingLevels(!paused, reducedMotion ? LEVELS_REDUCED_MS : LEVELS_MS)
  const unsaved = error ? null : saveProblemText(recording.save_problem)
  const [lowSpaceSeen, setLowSpaceSeen] = useState(false)
  const lowSpace = error || unsaved || lowSpaceSeen ? null : lowSpaceText(recording.low_space_min)
  const hint = error || unsaved ? null : noSignalText(levels)
  return (
    <>
      <div className={cx(styles.content, styles.live)}>
        <span className={cx(styles.dot, paused ? styles.dotPaused : styles.dotLive)} aria-hidden="true" />
        <span className={cx(styles.clock, 'num')} aria-label={`Elapsed ${clock}`}>
          {clock}
        </span>
        {paused && <span className={styles.pausedText}>Paused</span>}
        {/* Decoration only: levels are never announced; a missing source is, below. */}
        <span className={styles.meters} aria-hidden="true">
          <Meter source="mic" label="Microphone level" reading={levels?.mic} />
          <Meter source="system" label="PC sound level" reading={levels?.system} />
        </span>
        {paused ? (
          <button type="button" className={cx(styles.round, 'press')} aria-label="Resume recording" onClick={() => resume.mutate()} disabled={busy}>
            <Icon name="play" size={14} />
          </button>
        ) : (
          <button type="button" className={cx(styles.round, 'press')} aria-label="Pause recording" onClick={() => pause.mutate()} disabled={busy}>
            <Icon name="pause" size={14} />
          </button>
        )}
        <button type="button" className={cx(styles.stop, 'press')} onClick={() => stop.mutate()} disabled={busy}>
          <Icon name="stop" size={12} />
          Stop
        </button>
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {errorText(error)}
        </p>
      )}
      {unsaved && (
        <p className={styles.error} role="alert">
          {unsaved.full}
        </p>
      )}
      <div className={styles.hintRegion} aria-live="polite">
        {hint && <p className={styles.hint}>{hint}</p>}
        {lowSpace && (
          <p className={cx(styles.hint, styles.warning)}>
            {lowSpace}
            <button type="button" className={cx(styles.dismiss, 'press')} aria-label="Dismiss the disk warning" onClick={() => setLowSpaceSeen(true)}>
              <Icon name="close" size={12} />
            </button>
          </p>
        )}
      </div>
    </>
  )
}

function Meter({ source, label, reading }: { source: 'mic' | 'system'; label: string; reading: SourceLevel | undefined }) {
  const silent = reading?.signal === false
  return (
    <span className={cx(styles.meter, source === 'mic' && styles.mine, silent && styles.silent)} data-meter={source} title={label}>
      {barScales(silent ? 0 : (reading?.level ?? 0)).map((scale, i) => (
        <span key={i} className={styles.bar} style={{ transform: `scaleY(${scale.toFixed(3)})` }} />
      ))}
    </span>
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

/** The window title says so too, so the recording shows in the taskbar. */
function useWindowTitle(kind: Kind, wasRecording: boolean) {
  useEffect(() => {
    const base = APP_NAME
    document.title =
      kind === 'paused' ? `Paused: ${base}`
      : kind === 'recording' ? `● Recording: ${base}`
      : kind === 'unknown' && wasRecording ? `Recording state unknown: ${base}`
      : base
  }, [kind, wasRecording])
}
