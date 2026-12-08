import { useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useAddSpeaker } from '../../api/queries'
import type { MeetingDetail } from '../../api/types'
import floating from '../../components/Floating.module.css'
import { Icon } from '../../components/Icon'
import { Popover } from '../../components/Popover'
import { cx } from '../../lib/cx'
import { nameOf, needsName, speakersInOrder } from '../../lib/speakers'
import styles from './Participants.module.css'
import { Avatar, PeopleList } from './People'

type Speaker = MeetingDetail['speakers'][number]

const SHOWN_AVATARS = 4

/** Who was in the meeting: their letters and names on one button, which opens the list to edit. */
export function Participants({ meetingId, speakers: unsorted }: { meetingId: number; speakers: readonly Speaker[] }) {
  const speakers = speakersInOrder(unsorted)
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const unnamed = speakers.filter(needsName).length
  const named = speakers.length - unnamed
  const names = speakers.map(nameOf).join(', ')
  const unnamedText = unnamed === 1 ? '1 needs a name' : `${String(unnamed)} need names`

  return (
    <div className={floating.anchor} ref={anchor}>
      <button
        ref={trigger}
        type="button"
        className={cx(styles.trigger, 'press')}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={speakers.length > 0 ? `Participants: ${names}${unnamed > 0 ? `, ${unnamedText}` : ''}` : 'Add participants'}
        onClick={() => setOpen(!open)}
      >
        {speakers.length > 0 ? (
          <>
            <span className={styles.stack}>
              {speakers.slice(0, SHOWN_AVATARS).map((s) => (
                <Avatar key={s.label} speaker={s} small />
              ))}
              {speakers.length > SHOWN_AVATARS && <span className={styles.more}>+{speakers.length - SHOWN_AVATARS}</span>}
            </span>
            <span className={styles.names}>{names}</span>
            {unnamed > 0 && <span className={styles.unnamed}>{unnamedText}</span>}
          </>
        ) : (
          <>
            <Icon name="plus" size={14} />
            <span className={styles.names}>Add</span>
          </>
        )}
        <Icon name="chevron" size={14} />
      </button>
      {open && (
        <Popover label="Participants" anchor={anchor} trigger={trigger} onClose={() => setOpen(false)} className={styles.panel}>
          <div className={styles.panelHead}>
            <span className={styles.panelTitle} tabIndex={-1} data-autofocus>
              Participants
            </span>
            {speakers.length > 0 && (
              <span className={styles.count}>
                {named} of {speakers.length} named
              </span>
            )}
          </div>
          {speakers.length > 0 && <PeopleList meetingId={meetingId} speakers={speakers} />}
          <AddPerson meetingId={meetingId} />
        </Popover>
      )}
    </div>
  )
}

function AddPerson({ meetingId }: { meetingId: number }) {
  const add = useAddSpeaker(meetingId)
  const [name, setName] = useState('')
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (name.trim() && !add.isPending) add.mutate(name.trim(), { onSuccess: () => setName('') })
  }
  return (
    <form className={styles.add} onSubmit={submit}>
      <span className={styles.addIcon} aria-hidden="true">
        <Icon name="plus" size={14} />
      </span>
      <input
        className={styles.addInput}
        aria-label="Add a participant"
        placeholder="Add a participant"
        value={name}
        maxLength={100}
        // Not disabled, which would drop the focus before the next name.
        readOnly={add.isPending}
        onChange={(e) => setName(e.target.value)}
      />
      {add.isError && (
        <p className={styles.error} role="alert">
          {errorText(add.error)}
        </p>
      )}
    </form>
  )
}
