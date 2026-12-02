import { useEffect, useId, useState, type Ref } from 'react'
import { errorText } from '../../api/errors'
import type { SaveStatus } from '../../lib/autosave'
import { cx } from '../../lib/cx'
import styles from './NotesSection.module.css'
import { useNoteDraft, useNoteDrafts } from './noteDraftsContext'

interface Props {
  meetingId: number
  /** The note as the service has it. A draft not yet saved is shown instead. */
  saved: string
  recording: boolean
  ref?: Ref<HTMLElement>
}

export function NotesSection({ meetingId, saved, recording, ref }: Props) {
  const drafts = useNoteDrafts()
  const draft = useNoteDraft(meetingId)
  const status = draft?.status ?? 'saved'
  const announcement = useSaveAnnouncement(status)
  const headingId = useId()
  const hintId = useId()

  // Leaving the meeting saves at once; the draft keeps saving in the background.
  useEffect(() => () => void drafts.flush(meetingId), [drafts, meetingId])

  return (
    <section ref={ref} className={cx(styles.section, recording && styles.live)} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        Your notes
      </h2>
      <textarea
        className={styles.editor}
        aria-labelledby={headingId}
        aria-describedby={recording ? hintId : undefined}
        value={draft?.text ?? saved}
        spellCheck
        placeholder={recording ? 'Points to raise, decisions you want in the summary' : 'Nothing written for this meeting'}
        onChange={(e) => drafts.edit(meetingId, e.target.value)}
        onBlur={() => void drafts.flush(meetingId)}
      />
      {status === 'failed' && (
        <p className={styles.failure}>
          {errorText(draft?.error)} Your text is kept here and saving is tried again every few seconds.
        </p>
      )}
      {recording && (
        <p id={hintId} className={styles.hint}>
          Write while the meeting runs. Your notes count as the most important points when the summary is written after
          you stop.
        </p>
      )}
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
    </section>
  )
}

/** Only a failure, and the first save after one, are read out; not every pause in typing. */
function useSaveAnnouncement(status: SaveStatus): string {
  const [previous, setPrevious] = useState(status)
  const [failed, setFailed] = useState(false)
  const [message, setMessage] = useState('')
  if (status !== previous) {
    setPrevious(status)
    if (status === 'failed' && !failed) {
      setFailed(true)
      setMessage('Notes not saved. Trying again.')
    } else if (status === 'saved' && failed) {
      setFailed(false)
      setMessage('Notes saved.')
    }
  }
  return message
}
