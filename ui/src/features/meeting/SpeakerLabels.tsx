import { useId, useState } from 'react'
import { errorText } from '../../api/errors'
import { useAddSpeakerLabels, useRemoveSpeakerLabels, useSpeakersStatus, useUpdateMeeting } from '../../api/queries'
import type { Meeting } from '../../api/types'
import { Button } from '../../components/Button'
import { Checkbox } from '../../components/Checkbox'
import { Dialog } from '../../components/Dialog'
import { cx } from '../../lib/cx'
import { formatDateTime } from '../../lib/format'
import { speakerDownloadNote } from '../../lib/speakers'
import type { MeetingState } from '../../lib/status'
import controls from '../../styles/controls.module.css'
import styles from './SpeakerLabels.module.css'

const MAX_OTHER_VOICES = 30

/**
 * The meeting's speaker-label switch. Before processing labels it is a checkbox; after, labels are
 * added (while the audio is kept) or removed as their own actions.
 */
export function SpeakerLabels({ meeting, state }: { meeting: Meeting; state: MeetingState }) {
  const update = useUpdateMeeting(meeting.id)
  const status = useSpeakersStatus()
  const setupNote =
    status.data && !status.data.usable
      ? `Not set up yet: ${status.data.reason ?? 'see Settings.'}`
      : speakerDownloadNote(status.data)

  if (meeting.label_speakers_editable) {
    return (
      <div className={styles.block}>
        <Checkbox
          label="Label speakers"
          checked={meeting.label_speakers}
          disabled={update.isPending}
          onChange={(label_speakers) => update.mutate({ label_speakers })}
          hint={meeting.label_speakers ? setupNote : null}
        />
        {update.error && (
          <p className={styles.error} role="alert">
            Not saved: {errorText(update.error)}
          </p>
        )}
      </div>
    )
  }

  // A failed redo or label job leaves the meeting processed; a failed first processing does not.
  const processed = state.kind === 'done' || (state.kind === 'failed' && (state.redo || state.labels))
  const labelled = meeting.labels_state === 'done'
  return (
    <div className={cx(styles.block, labelled && styles.line)}>
      <p className={styles.state}>{stateText(meeting)}</p>
      {meeting.labels_reason && meeting.labels_state !== 'done' && (
        <p className={styles.reason}>{meeting.labels_reason}</p>
      )}
      {processed && (
        <div className={styles.actions}>
          {meeting.has_audio ? (
            <AddLabels meeting={meeting} again={labelled} setupNote={setupNote} />
          ) : (
            !labelled && <p className={styles.reason}>Labels can no longer be added: the audio was deleted.</p>
          )}
          {labelled && <RemoveLabels meeting={meeting} />}
        </div>
      )}
    </div>
  )
}

function stateText(meeting: Meeting): string {
  switch (meeting.labels_state) {
    case 'done':
      return 'Speakers labelled'
    case 'skipped':
      return 'Speaker labels skipped'
    case 'failed':
      return 'Speaker labels failed'
    default:
      return meeting.label_speakers ? 'Speaker labels on' : 'No speaker labels'
  }
}

function AddLabels({ meeting, again, setupNote }: { meeting: Meeting; again: boolean; setupNote: string | null }) {
  const [open, setOpen] = useState(false)
  const [withSummary, setWithSummary] = useState(true)
  const [voices, setVoices] = useState(meeting.other_voices == null ? '' : String(meeting.other_voices))
  const voicesId = useId()
  const count = voices.trim() === '' ? null : Number(voices)
  const countOk = count == null || (Number.isInteger(count) && count >= 1 && count <= MAX_OTHER_VOICES)
  const add = useAddSpeakerLabels(meeting.id)
  const until = meeting.audio_delete_after ? formatDateTime(new Date(meeting.audio_delete_after)) : null
  return (
    <>
      <Button
        size="sm"
        variant="accent"
        onClick={() => {
          setVoices(meeting.other_voices == null ? '' : String(meeting.other_voices))
          setOpen(true)
        }}
      >
        {again ? 'Label speakers again' : 'Add speaker labels'}
      </Button>
      <Dialog
        open={open}
        title={again ? 'Label the speakers again?' : 'Add speaker labels?'}
        onClose={() => setOpen(false)}
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={add.isPending || !countOk}
              onClick={() => add.mutate({ withSummary, otherVoices: count }, { onSuccess: () => setOpen(false) })}
            >
              {add.isPending ? 'Queuing…' : again ? 'Label again' : 'Add labels'}
            </Button>
          </>
        }
      >
        <p>
          The computer audio is split by voice on this PC. It takes a while and can mix people up when they talk over
          each other.{again ? ' Names you gave stay with the same voice.' : ''}
        </p>
        {until && <p className={styles.reason}>The audio is kept until {until}; after that labels can no longer be added.</p>}
        <div className={styles.voices}>
          <label htmlFor={voicesId}>People in the call besides you</label>
          <input
            id={voicesId}
            type="number"
            className={`${controls.input} ${styles.voicesInput}`}
            min={1}
            max={MAX_OTHER_VOICES}
            step={1}
            placeholder="Auto"
            aria-invalid={countOk ? undefined : true}
            value={voices}
            onChange={(e) => setVoices(e.target.value)}
          />
        </div>
        <Checkbox
          label="Also write the summary again, with the names"
          checked={withSummary}
          onChange={setWithSummary}
          hint="The current summary is kept as an earlier version."
        />
        {setupNote && <p className={styles.reason}>{setupNote}</p>}
        {add.error && (
          <p className={styles.error} role="alert">
            {errorText(add.error)}
          </p>
        )}
      </Dialog>
    </>
  )
}

function RemoveLabels({ meeting }: { meeting: Meeting }) {
  const [open, setOpen] = useState(false)
  const remove = useRemoveSpeakerLabels(meeting.id)
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        Remove labels
      </Button>
      <Dialog
        open={open}
        title="Remove the speaker labels?"
        onClose={() => setOpen(false)}
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => remove.mutate(undefined, { onSuccess: () => setOpen(false) })}
            >
              {remove.isPending ? 'Removing…' : 'Remove labels'}
            </Button>
          </>
        }
      >
        <p>
          The computer-audio lines go back to “others” and the names you gave those speakers are lost. The summary
          stays as it is.
          {meeting.has_audio ? '' : ' The audio is deleted, so the labels cannot be added again.'}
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
