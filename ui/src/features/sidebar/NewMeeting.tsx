import { useId, useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useCreateMeeting, useSettings } from '../../api/queries'
import type { Space } from '../../api/types'
import { Button } from '../../components/Button'
import floating from '../../components/Floating.module.css'
import { Icon } from '../../components/Icon'
import { Menu } from '../../components/Menu'
import { Popover } from '../../components/Popover'
import { cx } from '../../lib/cx'
import { SPACES } from '../../lib/engines'
import controls from '../../styles/controls.module.css'
import styles from './NewMeeting.module.css'

const LABEL = 'New meeting without a recording'

interface Props {
  /** Null while a recording cannot be started from here. */
  onRecord: (() => void) | null
  onImport: () => void
  onCreated: (meetingId: number) => void
}

/** The side menu's main button: a recorded meeting, one that holds notes only, or one from an audio file. */
export function StartMeeting({ onRecord, onImport, onCreated }: Props) {
  const [formOpen, setFormOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <div className={cx(floating.anchor, styles.start)} ref={anchor}>
      <Menu
        className={styles.startMenu}
        buttonClassName={styles.startButton}
        triggerRef={trigger}
        label="Start new meeting"
        button={
          <>
            <Icon name="plus" size={16} />
            <span className={styles.startLong}>Start new meeting</span>
            <span className={styles.startShort}>New meeting</span>
          </>
        }
        buttonLabel="Start new meeting"
        items={[
          {
            key: 'record',
            label: 'Record a meeting',
            hint: onRecord ? 'Sound, transcript and summary' : 'Not available right now',
            disabled: !onRecord,
            onSelect: () => onRecord?.(),
          },
          { key: 'notes', label: 'Notes only', hint: 'A meeting without a recording', onSelect: () => setFormOpen(true) },
          { key: 'import', label: 'Import an audio file', hint: 'Transcript and summary from a file', onSelect: onImport },
        ]}
      />
      {formOpen && (
        <Popover label={LABEL} anchor={anchor} trigger={trigger} onClose={() => setFormOpen(false)}>
          <NewMeetingForm
            onCancel={() => {
              setFormOpen(false)
              trigger.current?.focus()
            }}
            onCreated={(id) => {
              setFormOpen(false)
              trigger.current?.focus()
              onCreated(id)
            }}
          />
        </Popover>
      )}
    </div>
  )
}

function NewMeetingForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (meetingId: number) => void }) {
  const settings = useSettings()
  const create = useCreateMeeting()
  const [title, setTitle] = useState('')
  const [space, setSpace] = useState<Space | null>(null)
  const [missing, setMissing] = useState(false)
  const id = useId()
  const chosenSpace = space ?? settings.data?.default_space ?? 'work'

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    const name = title.trim()
    if (!name) {
      setMissing(true)
      return
    }
    create.mutate({ title: name, space: chosenSpace }, { onSuccess: (meeting) => onCreated(meeting.id) })
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <p className={styles.title}>{LABEL}</p>
      <div className={styles.field}>
        <label htmlFor={`${id}-title`} className={styles.label}>
          Title
        </label>
        <input
          id={`${id}-title`}
          className={controls.input}
          value={title}
          maxLength={300}
          data-autofocus
          aria-invalid={missing || undefined}
          aria-describedby={missing ? `${id}-error` : undefined}
          onChange={(e) => {
            setTitle(e.target.value)
            if (e.target.value.trim()) setMissing(false)
          }}
        />
        {missing && (
          <p id={`${id}-error`} className={styles.error}>
            Give the meeting a title.
          </p>
        )}
      </div>
      <fieldset className={styles.spaces}>
        <legend className={styles.label}>Space</legend>
        <div className={styles.radios}>
          {SPACES.map((s) => (
            <label key={s.value} className={styles.radio}>
              <input
                type="radio"
                className={controls.radio}
                name={`${id}-space`}
                value={s.value}
                checked={chosenSpace === s.value}
                onChange={() => setSpace(s.value)}
              />
              {s.label}
            </label>
          ))}
        </div>
      </fieldset>
      {create.error && (
        <p className={styles.error} role="alert">
          Not created: {errorText(create.error)}
        </p>
      )}
      <div className={styles.actions}>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" type="submit" variant="primary" disabled={create.isPending}>
          {create.isPending ? 'Creating…' : 'Create'}
        </Button>
      </div>
    </form>
  )
}
