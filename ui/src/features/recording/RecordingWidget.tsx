import { useEffect } from 'react'
import { errorText } from '../../api/errors'
import { useLiveState, useRecordingControls } from '../../api/queries'
import { useTheme } from '../../app/useTheme'
import { Icon } from '../../components/Icon'
import { cx } from '../../lib/cx'
import { formatClock } from '../../lib/format'
import { openMainWindow } from '../../shell/shell'
import pill from './RecordingPill.module.css'
import styles from './RecordingWidget.module.css'

/** The recorder as its own small window, on top of other apps while the main window is away. */
export function RecordingWidget() {
  useTheme()
  useEffect(() => {
    document.documentElement.dataset.window = 'widget'
    return () => {
      delete document.documentElement.dataset.window
    }
  }, [])
  const recording = useLiveState().snapshot?.recording
  const { pause, resume, stop } = useRecordingControls()
  const active = recording?.active === true && recording.state !== 'stopped'
  const paused = active && recording.state === 'paused'
  const busy = pause.isPending || resume.isPending || stop.isPending
  const error = pause.error ?? resume.error ?? stop.error
  const clock = active ? formatClock(recording.elapsed_ms) : ''
  return (
    // The window is dragged by anything that is not a button.
    <div className={styles.widget} role="region" aria-label="Recorder" data-tauri-drag-region>
      <span className={cx(pill.dot, paused ? pill.dotPaused : active && pill.dotLive)} aria-hidden="true" data-tauri-drag-region />
      {error ? (
        <span className={styles.text} role="alert" title={errorText(error)} data-tauri-drag-region>
          {errorText(error)}
        </span>
      ) : (
        <span className={styles.text} data-tauri-drag-region>
          {active && (
            <span className={cx(pill.clock, 'num')} aria-label={`Elapsed ${clock}`} data-tauri-drag-region>
              {clock}
            </span>
          )}
          {paused && (
            <span className={pill.pausedText} data-tauri-drag-region>
              Paused
            </span>
          )}
        </span>
      )}
      {paused ? (
        <button type="button" className={cx(pill.round, 'press')} aria-label="Resume recording" title="Resume" onClick={() => resume.mutate()} disabled={busy}>
          <Icon name="play" size={14} />
        </button>
      ) : (
        <button type="button" className={cx(pill.round, 'press')} aria-label="Pause recording" title="Pause" onClick={() => pause.mutate()} disabled={busy || !active}>
          <Icon name="pause" size={14} />
        </button>
      )}
      <button type="button" className={cx(pill.stop, 'press')} onClick={() => stop.mutate()} disabled={busy || !active}>
        <Icon name="stop" size={12} />
        Stop
      </button>
      <button type="button" className={cx(pill.round, 'press')} aria-label="Open AfterWords" title="Open AfterWords" onClick={() => void openMainWindow()}>
        <Icon name="open" size={15} />
      </button>
    </div>
  )
}
