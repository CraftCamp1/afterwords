import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useCreateTag, useMeetingTag, useTags } from '../../api/queries'
import type { Meeting } from '../../api/types'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { TagDot } from '../../components/TagDot'
import { TAG_COLORS } from '../../lib/tagColors'
import { cx } from '../../lib/cx'
import controls from '../../styles/controls.module.css'
import styles from './TagPicker.module.css'

export function TagPicker({ meeting, labelledBy }: { meeting: Meeting; labelledBy: string }) {
  const [open, setOpen] = useState(false)
  const assign = useMeetingTag(meeting.id)
  const root = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  const close = () => {
    setOpen(false)
    toggle.current?.focus()
  }

  return (
    <div className={styles.picker} ref={root} aria-labelledby={labelledBy} role="group">
      {meeting.tags.map((tag) => (
        <span key={tag.id} className={styles.tag}>
          <TagDot color={tag.color} />
          {tag.name}
          <button
            type="button"
            className={styles.remove}
            aria-label={`Remove tag ${tag.name}`}
            onClick={() => assign.mutate({ tagId: tag.id, assigned: false })}
          >
            <Icon name="close" size={11} />
          </button>
        </span>
      ))}
      <button
        ref={toggle}
        type="button"
        className={styles.add}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <Icon name="plus" size={12} />
        {meeting.tags.length === 0 ? 'Add tag' : 'Tag'}
      </button>
      {open && <TagPopover meeting={meeting} onClose={close} />}
      {assign.error && <span className={styles.error}>{errorText(assign.error)}</span>}
    </div>
  )
}

function TagPopover({ meeting, onClose }: { meeting: Meeting; onClose: () => void }) {
  const tags = useTags()
  const assign = useMeetingTag(meeting.id)
  const create = useCreateTag()
  const [query, setQuery] = useState('')
  const [color, setColor] = useState<string>(TAG_COLORS[0].value)
  const inputId = useId()
  const assigned = new Set(meeting.tags.map((t) => t.id))
  const name = query.trim()
  const shown = (tags.data ?? []).filter((t) => t.name.toLowerCase().includes(name.toLowerCase()))
  const exists = (tags.data ?? []).some((t) => t.name.toLowerCase() === name.toLowerCase())

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (!name || exists) return
    create.mutate(
      { name, color },
      {
        onSuccess: (tag) => {
          assign.mutate({ tagId: tag.id, assigned: true })
          setQuery('')
        },
      },
    )
  }

  return (
    <div
      className={styles.popover}
      role="dialog"
      aria-label="Tags for this meeting"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <form onSubmit={submit}>
        <label htmlFor={inputId} className="visually-hidden">
          Find or create a tag
        </label>
        <input
          id={inputId}
          className={controls.input}
          placeholder="Find or create a tag"
          value={query}
          maxLength={50}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
      </form>
      <ul className={styles.options}>
        {shown.map((tag) => (
          <li key={tag.id}>
            <label className={styles.option}>
              <input
                type="checkbox"
                checked={assigned.has(tag.id)}
                onChange={(e) => assign.mutate({ tagId: tag.id, assigned: e.target.checked })}
              />
              <TagDot color={tag.color} />
              <span className={styles.optionName}>{tag.name}</span>
            </label>
          </li>
        ))}
        {tags.data && shown.length === 0 && !name && <li className={styles.empty}>No tags yet. Type a name to create one.</li>}
      </ul>
      {name && !exists && (
        <form className={styles.create} onSubmit={submit}>
          <fieldset className={styles.colors}>
            <legend className="visually-hidden">Color for the new tag</legend>
            {TAG_COLORS.map((c) => (
              <label key={c.value} className={styles.swatchLabel} title={c.name}>
                <input
                  type="radio"
                  name="tag-color"
                  className="visually-hidden"
                  checked={color === c.value}
                  onChange={() => setColor(c.value)}
                />
                <span className={cx(styles.swatch, color === c.value && styles.swatchOn)} style={{ background: c.value }} />
                <span className="visually-hidden">{c.name}</span>
              </label>
            ))}
          </fieldset>
          <Button type="submit" size="sm" variant="primary" disabled={create.isPending}>
            Create “{name}”
          </Button>
        </form>
      )}
      {(assign.error ?? create.error) && (
        <p className={styles.error} role="alert">
          {assign.error ? 'The tag was not changed: ' : 'The tag was not created: '}
          {errorText(assign.error ?? create.error)}
        </p>
      )}
    </div>
  )
}
