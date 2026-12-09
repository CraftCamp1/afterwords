import { useState } from 'react'
import { Button } from '../../components/Button'
import { RECORDING_NOTICE, copyRecordingNotice } from '../../lib/recordingNotice'
import styles from './RecordingNotice.module.css'

/** The consent tip in Settings, with a sentence to paste into an invitation or the call chat. */
export function RecordingNotice() {
  const [status, setStatus] = useState('')
  const copy = () => {
    copyRecordingNotice().then(
      () => setStatus('Copied'),
      () => setStatus('Not copied: the clipboard could not be written.'),
    )
  }
  return (
    <div className={styles.notice}>
      <p className={styles.text}>
        <strong>Before you record:</strong> tell the others in the meeting, for example in the invitation or the
        call chat. For work meetings, check what your employer allows, both for recording and for sending the text
        to an engine that is not on this PC.
      </p>
      <blockquote className={styles.quote}>{RECORDING_NOTICE}</blockquote>
      <div className={styles.actions}>
        <Button size="sm" onClick={copy}>
          Copy notice
        </Button>
        <span className={styles.status} role="status">
          {status}
        </span>
      </div>
    </div>
  )
}
