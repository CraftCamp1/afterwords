import { useState } from 'react'
import { errorText } from '../../api/errors'
import { useDeleteMeeting, useUpdateMeeting } from '../../api/queries'
import type { Meeting } from '../../api/types'
import { Button } from '../../components/Button'
import { CloudNotice } from '../../components/CloudNotice'
import { Dialog } from '../../components/Dialog'
import { EngineSelect } from '../../components/EngineSelect'
import { Icon } from '../../components/Icon'
import { SPACES } from '../../lib/engines'
import { formatLength } from '../../lib/format'
import type { MeetingState } from '../../lib/status'
import controls from '../../styles/controls.module.css'
import styles from './MeetingHeader.module.css'
import { SpeakerLabels } from './SpeakerLabels'
import { StartTimeEditor } from './StartTimeEditor'
import { TagPicker } from './TagPicker'
import { TitleEditor } from './TitleEditor'

const LANGUAGES: Record<string, string> = { en: 'English', no: 'Norwegian', nb: 'Norwegian', nn: 'Norwegian' }

export function MeetingHeader({ meeting, state, onDeleted }: { meeting: Meeting; state: MeetingState; onDeleted: () => void }) {
  const update = useUpdateMeeting(meeting.id)
  const rename = useUpdateMeeting(meeting.id)
  const language = meeting.language ? (LANGUAGES[meeting.language] ?? meeting.language) : null

  return (
    <header className={styles.header}>
      <div className={styles.titleRow}>
        <TitleEditor
          title={meeting.title}
          onSave={(title) => rename.mutateAsync({ title })}
        />
        <DeleteMeeting meeting={meeting} state={state} onDeleted={onDeleted} />
      </div>

      <div className={styles.meta}>
        <StartTimeEditor startedAt={meeting.started_at} onSave={(started_at) => update.mutateAsync({ started_at })} />
        {meeting.duration_ms != null && <span className="num">{formatLength(meeting.duration_ms)}</span>}
        {language && <span>{language}</span>}
        {meeting.has_audio && <span title="Deleted automatically after the retention time in Settings">Audio kept on this PC</span>}
      </div>

      <div className={styles.properties}>
        <label className={styles.property}>
          <span className={styles.propertyLabel}>Space</span>
          <select
            className={controls.select}
            value={meeting.space}
            onChange={(e) => update.mutate({ space: e.target.value === 'personal' ? 'personal' : 'work' })}
          >
            {SPACES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.property}>
          <span className={styles.propertyLabel}>Summary engine</span>
          <EngineSelect value={meeting.engine} onChange={(engine) => update.mutate({ engine })} />
        </label>
        <div className={styles.property}>
          <span className={styles.propertyLabel} id="tags-label">
            Tags
          </span>
          <TagPicker meeting={meeting} labelledBy="tags-label" />
        </div>
        <div className={styles.property}>
          <span className={styles.propertyLabel}>Speakers</span>
          <SpeakerLabels meeting={meeting} state={state} />
        </div>
      </div>
      <CloudNotice engine={meeting.engine} compact />
      {update.error && (
        <p className={styles.error} role="alert">
          Not saved: {errorText(update.error)}
        </p>
      )}
    </header>
  )
}

function DeleteMeeting({ meeting, state, onDeleted }: { meeting: Meeting; state: MeetingState; onDeleted: () => void }) {
  const [open, setOpen] = useState(false)
  const remove = useDeleteMeeting()
  const blocked =
    state.kind === 'recording' ? 'Stop the recording before deleting it.'
    : state.kind === 'processing' ? 'Wait until processing is done, then delete it.'
    : null
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        icon={<Icon name="trash" />}
        onClick={() => setOpen(true)}
        disabled={blocked != null}
        title={blocked ?? undefined}
      >
        Delete
      </Button>
      <Dialog
        open={open}
        title="Delete this meeting?"
        onClose={() => setOpen(false)}
        actions={
          <>
            <Button onClick={() => setOpen(false)} autoFocus>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(meeting.id, {
                  onSuccess: () => {
                    setOpen(false)
                    onDeleted()
                  },
                })
              }
            >
              {remove.isPending ? 'Deleting…' : 'Delete meeting'}
            </Button>
          </>
        }
      >
        <p>
          “{meeting.title}” is deleted from this PC with its transcript, every summary version, your notes and any audio
          that is still kept. This cannot be undone.
        </p>
        {remove.error && (
          <p className={styles.error} role="alert">
            {errorText(remove.error)}
          </p>
        )}
      </Dialog>
    </>
  )
}
