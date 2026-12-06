import { useEffect, useId, type Ref } from 'react'
import { errorText } from '../../api/errors'
import { usePictureActions } from '../../api/queries'
import { cx } from '../../lib/cx'
import { pastedPictures } from '../../lib/pictures'
import { useSaveAnnouncement } from '../../lib/useSaveAnnouncement'
import { NotePictures } from './NotePictures'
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
  const pictures = usePictureActions(meetingId)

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
        onPaste={(e) => {
          const files = pastedPictures(e.clipboardData)
          if (files.length === 0) return
          e.preventDefault()
          for (const file of files) pictures.add.mutate(file)
        }}
      />
      <NotePictures meetingId={meetingId} actions={pictures} />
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
