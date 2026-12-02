import { useEffect, useId, useState } from 'react'
import { errorText } from '../../api/errors'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { SAVE_STATUS_TEXT, type SaveStatus } from '../../lib/autosave'
import { cx } from '../../lib/cx'
import controls from '../../styles/controls.module.css'
import styles from './NotesTab.module.css'
import { useNoteDraft, useNoteDrafts } from './noteDraftsContext'

interface Props {
  meetingId: number
  /** The note as the service has it. A draft not yet saved is shown instead. */
  saved: string
  recording: boolean
}

export function NotesTab({ meetingId, saved, recording }: Props) {
  const drafts = useNoteDrafts()
  const draft = useNoteDraft(meetingId)
  const status = draft?.status ?? 'saved'
  const announcement = useSaveAnnouncement(status)
  const hintId = useId()

  // Leaving the tab or the meeting saves at once; the draft keeps saving in the background.
  useEffect(() => () => void drafts.flush(meetingId), [drafts, meetingId])

  return (
    <div className={styles.tab}>
      <div className={styles.bar}>
        <p id={hintId} className={styles.hint}>
          Markdown. {recording ? 'Write while the meeting runs. ' : ''}Your notes count as the most important points
          when the summary is written.
        </p>
        <span className={cx(styles.status, styles[status])}>
          {status === 'saved' && <Icon name="check" size={14} />}
          <span>{SAVE_STATUS_TEXT[status]}</span>
          {status === 'failed' && (
            <Button size="sm" variant="ghost" onClick={() => void drafts.flush(meetingId)}>
              Try again
            </Button>
          )}
        </span>
      </div>
      {status === 'failed' && (
        <p className={styles.failure}>
          {errorText(draft?.error)} Your text is kept here and saving is tried again every few seconds.
        </p>
      )}
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
      <textarea
        className={cx(controls.textarea, styles.editor)}
        aria-label="My notes"
        aria-describedby={hintId}
        value={draft?.text ?? saved}
        spellCheck
        placeholder={'- Points to raise\n- Decisions you want in the summary'}
        onChange={(e) => drafts.edit(meetingId, e.target.value)}
        onBlur={() => void drafts.flush(meetingId)}
      />
    </div>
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
