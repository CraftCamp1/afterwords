import { useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useAddSpeaker, useRemoveSpeaker } from '../../api/queries'
import type { MeetingDetail } from '../../api/types'
import { Button } from '../../components/Button'
import floating from '../../components/Floating.module.css'
import { Icon } from '../../components/Icon'
import { Popover } from '../../components/Popover'
import { cx } from '../../lib/cx'
import { isRemovable, nameOf, speakersInOrder } from '../../lib/speakers'
import controls from '../../styles/controls.module.css'
import styles from './Participants.module.css'
import pills from './TagPicker.module.css'
import { RemoveSpeakerDialog, SpeakerNames } from './TranscriptDrawer'

type Speaker = MeetingDetail['speakers'][number]

/** Who was in the meeting, as pills: detected speakers and people added by hand. */
export function Participants({ meetingId, speakers: unsorted }: { meetingId: number; speakers: readonly Speaker[] }) {
  const speakers = speakersInOrder(unsorted)
  const remove = useRemoveSpeaker(meetingId)
  const [open, setOpen] = useState<'add' | 'rename' | null>(null)
  const [removing, setRemoving] = useState<Speaker | null>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const addTrigger = useRef<HTMLButtonElement>(null)
  const renameTrigger = useRef<HTMLButtonElement>(null)

  return (
    <div className={cx(floating.anchor, pills.picker)} ref={anchor}>
      {speakers.length > 0 && (
        <ul className={pills.pills} aria-label="Participants">
          {speakers.map((speaker) => (
            <li key={speaker.label} className={cx(pills.pill, styles.pill, !isRemovable(speaker) && styles.fixed)} title={nameOf(speaker)}>
              <button type="button" className={cx(pills.pillName, styles.name)} onClick={() => setOpen('rename')}>
                {nameOf(speaker)}
              </button>
              {isRemovable(speaker) && (
                <button
                  type="button"
                  className={pills.remove}
                  aria-label={`Remove ${nameOf(speaker)}`}
                  disabled={remove.isPending}
                  // Someone added by hand has no lines to lose, so there is nothing to confirm.
                  onClick={() => (speaker.added ? remove.mutate(speaker.label) : setRemoving(speaker))}
                >
                  <Icon name="close" size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {speakers.length > 0 && (
        <Button
          icon="edit"
          ref={renameTrigger}
          size="sm"
          variant="ghost"
          aria-expanded={open === 'rename'}
          aria-haspopup="dialog"
          onClick={() => setOpen(open === 'rename' ? null : 'rename')}
        >
          Rename participants
        </Button>
      )}
      <button
        ref={addTrigger}
        type="button"
        className={cx(pills.add, 'press')}
        aria-label="Add a participant"
        title="Add a participant"
        aria-expanded={open === 'add'}
        aria-haspopup="dialog"
        onClick={() => setOpen(open === 'add' ? null : 'add')}
      >
        <Icon name="plus" size={14} />
      </button>
      {remove.isError && <span className={pills.error} role="alert">{errorText(remove.error)}</span>}
      {open === 'rename' && (
        <Popover label="Rename participants" anchor={anchor} trigger={renameTrigger} onClose={() => setOpen(null)}>
          <div className={styles.rename}>
            <SpeakerNames meetingId={meetingId} speakers={speakers} />
          </div>
        </Popover>
      )}
      {open === 'add' && (
        <Popover label="Add a participant" anchor={anchor} trigger={addTrigger} onClose={() => setOpen(null)}>
          <AddForm meetingId={meetingId} onAdded={() => setOpen(null)} />
        </Popover>
      )}
      {removing && <RemoveSpeakerDialog meetingId={meetingId} speaker={removing} onClose={() => setRemoving(null)} />}
    </div>
  )
}

function AddForm({ meetingId, onAdded }: { meetingId: number; onAdded: () => void }) {
  const add = useAddSpeaker(meetingId)
  const [name, setName] = useState('')
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (name.trim()) add.mutate(name.trim(), { onSuccess: onAdded })
  }
  return (
    <form className={styles.addForm} onSubmit={submit}>
      <input
        className={controls.input}
        aria-label="Name"
        placeholder="Name"
        value={name}
        maxLength={100}
        autoFocus
        onChange={(e) => setName(e.target.value)}
      />
      <Button size="sm" type="submit" variant="accent" disabled={!name.trim() || add.isPending}>
        Add
      </Button>
      {add.isError && (
        <p className={pills.error} role="alert">
          {errorText(add.error)}
        </p>
      )}
    </form>
  )
}
