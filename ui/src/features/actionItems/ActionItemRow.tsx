import { useId, useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import type { ActionItem, ActionItemCreate } from '../../api/types'
import { meetingsRoute, routeHash } from '../../app/route'
import { Button } from '../../components/Button'
import floating from '../../components/Floating.module.css'
import { Popover } from '../../components/Popover'
import { dueText, isOverdue } from '../../lib/actionItems'
import { cx } from '../../lib/cx'
import controls from '../../styles/controls.module.css'
import bar from '../meeting/MeetingTopBar.module.css'
import styles from './ActionItems.module.css'

export const MAX_TASK_CHARS = 500
export const MAX_FIELD_CHARS = 100

interface RowProps {
  item: ActionItem
  /** Shown as ticked, which differs from the item while a tick waits for the service. */
  done: boolean
  today: Date
  /** The meeting's title and date as a link back, on the page across meetings. */
  showMeeting: boolean
  onTick: (done: boolean) => void
  onSave: (input: ActionItemCreate) => Promise<unknown>
  onDelete: () => Promise<unknown>
  /** Where focus goes when an edit took the item out of the list. */
  focusInstead: () => void
}

const editId = (id: number) => `action-item-edit-${id}`

export function ActionItemRow({ item, done, today, showMeeting, onTick, onSave, onDelete, focusInstead }: RowProps) {
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const deleteButton = useRef<HTMLButtonElement>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const metaId = useId()
  const due = dueText(item)
  const overdue = isOverdue({ ...item, done }, today)
  const note = item.source === 'manual' ? 'Added by hand' : !item.in_summary ? 'No longer in the summary' : null

  if (editing) {
    return (
      <ItemForm
        title="Edit the action item"
        submitLabel="Save"
        initial={item}
        onSave={onSave}
        onDone={() => {
          setEditing(false)
          // An edit can move the row to another group, or out of the list: find it where it is now.
          window.setTimeout(() => {
            const button = document.getElementById(editId(item.id))
            if (button) button.focus()
            else focusInstead()
          }, 0)
        }}
      />
    )
  }

  return (
    <div className={cx(styles.row, done && styles.rowDone)}>
      <input
        type="checkbox"
        id={`action-item-${item.id}`}
        className={cx(controls.check, styles.check)}
        checked={done}
        aria-describedby={metaId}
        onChange={(e) => onTick(e.target.checked)}
      />
      <div className={styles.body}>
        <label htmlFor={`action-item-${item.id}`} className={styles.task}>
          {item.task}
        </label>
        <div id={metaId} className={styles.meta}>
          {item.owner && <span>{item.owner}</span>}
          {due && (
            <span className={cx(overdue && styles.overdue)}>
              {overdue && <span className={styles.warmDot} aria-hidden="true" />}
              {due}
              {overdue && <span className="visually-hidden"> (overdue)</span>}
            </span>
          )}
          {note && <span>{note}</span>}
          {showMeeting && (
            <a className={styles.meetingLink} href={routeHash(meetingsRoute(item.meeting_id))}>
              {item.meeting_title}, {meetingDate(item.meeting_started_at)}
            </a>
          )}
        </div>
      </div>
      <div className={styles.actions}>
        <Button id={editId(item.id)} size="sm" variant="ghost" aria-label={`Edit: ${item.task}`} onClick={() => setEditing(true)}>
          Edit
        </Button>
        <div className={floating.anchor} ref={anchor}>
          <Button
            ref={deleteButton}
            size="sm"
            variant="ghost"
            aria-label={`Delete: ${item.task}`}
            aria-haspopup="dialog"
            aria-expanded={confirming}
            onClick={() => {
              setDeleteError(null)
              setConfirming(!confirming)
            }}
          >
            Delete
          </Button>
          {confirming && (
            <Popover label="Delete this action item?" anchor={anchor} trigger={deleteButton} align="end" onClose={() => setConfirming(false)}>
              <div className={bar.confirm}>
                <p className={bar.confirmTitle}>Delete this action item?</p>
                <p className={bar.confirmText}>
                  {item.source === 'summary' && item.in_summary
                    ? 'A new summary that has it again brings it back, not ticked.'
                    : 'It cannot be brought back.'}
                </p>
                {deleteError && (
                  <p className={styles.error} role="alert">
                    Not deleted: {deleteError}
                  </p>
                )}
                <div className={bar.confirmActions}>
                  <Button
                    size="sm"
                    variant="ghost"
                    data-autofocus
                    onClick={() => {
                      setConfirming(false)
                      deleteButton.current?.focus()
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={deleting}
                    onClick={() => {
                      setDeleting(true)
                      onDelete().then(
                        () => setConfirming(false),
                        (error: unknown) => {
                          setDeleting(false)
                          setDeleteError(errorText(error))
                        },
                      )
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            </Popover>
          )}
        </div>
      </div>
    </div>
  )
}

function meetingDate(startedAt: string): string {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(new Date(startedAt))
}

interface FormProps {
  title: string
  submitLabel: string
  initial?: Pick<ActionItem, 'task' | 'owner' | 'due_text'>
  onSave: (input: ActionItemCreate) => Promise<unknown>
  onDone: () => void
}

/** Task, owner and due on the row itself; Escape or Cancel leaves it unchanged. */
export function ItemForm({ title, submitLabel, initial, onSave, onDone }: FormProps) {
  const [task, setTask] = useState(initial?.task ?? '')
  const [owner, setOwner] = useState(initial?.owner ?? '')
  const [due, setDue] = useState(initial?.due_text ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const id = useId()

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!task.trim()) {
      setProblem('Write the task.')
      document.getElementById(`${id}-task`)?.focus()
      return
    }
    setSaving(true)
    onSave({ task: task.trim(), owner: owner.trim() || null, due_text: due.trim() || null }).then(onDone, (error: unknown) => {
      setSaving(false)
      setProblem(`Not saved: ${errorText(error)}`)
    })
  }

  return (
    <form
      className={styles.form}
      aria-label={title}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onDone()
        }
      }}
    >
      <div className={styles.formTask}>
        <label htmlFor={`${id}-task`} className={styles.formLabel}>
          Task
        </label>
        <input
          id={`${id}-task`}
          className={controls.input}
          value={task}
          maxLength={MAX_TASK_CHARS}
          autoFocus
          aria-invalid={problem === 'Write the task.' || undefined}
          aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(e) => setTask(e.target.value)}
        />
      </div>
      <div className={styles.formRow}>
        <div className={styles.formField}>
          <label htmlFor={`${id}-owner`} className={styles.formLabel}>
            Owner
          </label>
          <input id={`${id}-owner`} className={controls.input} value={owner} maxLength={MAX_FIELD_CHARS} onChange={(e) => setOwner(e.target.value)} />
        </div>
        <div className={styles.formField}>
          <label htmlFor={`${id}-due`} className={styles.formLabel}>
            Due
          </label>
          <input
            id={`${id}-due`}
            className={controls.input}
            value={due}
            maxLength={MAX_FIELD_CHARS}
            placeholder="Friday, 24 Dec or 2026-12-24"
            onChange={(e) => setDue(e.target.value)}
          />
        </div>
      </div>
      {problem && (
        <p id={`${id}-problem`} className={styles.error} role="alert">
          {problem}
        </p>
      )}
      <div className={styles.formActions}>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={saving}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
