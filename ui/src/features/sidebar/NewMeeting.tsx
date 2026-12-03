import { useId, useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useCreateMeeting, useSettings } from '../../api/queries'
import type { Space } from '../../api/types'
import { Button } from '../../components/Button'
import floating from '../../components/Floating.module.css'
import { Icon } from '../../components/Icon'
import { Popover } from '../../components/Popover'
import { cx } from '../../lib/cx'
import { SPACES } from '../../lib/engines'
import controls from '../../styles/controls.module.css'
import styles from './NewMeeting.module.css'
import sidebar from './Sidebar.module.css'

const LABEL = 'New meeting without a recording'

/** A round "+" that opens a small form for a meeting that holds notes only. */
export function NewMeetingButton({ onCreated }: { onCreated: (meetingId: number) => void }) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <div className={floating.anchor} ref={anchor}>
      <button
        ref={trigger}
        type="button"
        className={cx(sidebar.iconButton, 'press')}
        aria-label={LABEL}
        title={LABEL}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="plus" size={17} />
      </button>
      {open && (
        <Popover label={LABEL} anchor={anchor} trigger={trigger} onClose={() => setOpen(false)}>
          <NewMeetingForm
            onCancel={() => {
              setOpen(false)
              trigger.current?.focus()
            }}
            onCreated={(id) => {
              setOpen(false)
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
