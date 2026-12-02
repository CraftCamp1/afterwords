import { useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useCreateTag, useDeleteTag, useTags, useUpdateTag } from '../../api/queries'
import type { Tag } from '../../api/types'
import { Button } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import { ErrorState, Loading } from '../../components/States'
import { TagDot } from '../../components/TagDot'
import { TAG_COLORS } from '../../lib/tagColors'
import controls from '../../styles/controls.module.css'
import styles from './SettingsPage.module.css'

export function TagsSettings() {
  const tags = useTags()
  return (
    <section id="tags" className={styles.section} aria-labelledby="tags-title">
      <h2 id="tags-title" className={styles.sectionTitle} tabIndex={-1}>
        Tags
      </h2>
      <p className={styles.sectionText}>Tags can also be created from a meeting. A deleted tag is removed from its meetings.</p>
      <NewTag />
      {tags.isPending && <Loading label="Loading tags" />}
      {tags.isError && <ErrorState error={tags.error} onRetry={() => void tags.refetch()} />}
      {tags.data?.length === 0 && <p className={styles.sectionText}>No tags yet.</p>}
      <ul className={styles.tagRows}>
        {tags.data?.map((tag) => (
          <li key={tag.id}>
            <TagRow tag={tag} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function NewTag() {
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(TAG_COLORS[0].value)
  const create = useCreateTag()

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    create.mutate({ name: name.trim(), color: color || null }, { onSuccess: () => setName('') })
  }

  return (
    <form className={styles.tagRow} onSubmit={submit}>
      <TagDot color={color || null} />
      <input
        className={controls.input}
        aria-label="New tag name"
        placeholder="New tag"
        value={name}
        maxLength={50}
        onChange={(e) => setName(e.target.value)}
      />
      <select
        className={controls.select}
        aria-label="New tag color"
        value={color}
        onChange={(e) => setColor(e.target.value)}
      >
        <option value="">No color</option>
        {TAG_COLORS.map((c) => (
          <option key={c.value} value={c.value}>
            {c.name}
          </option>
        ))}
      </select>
      <span />
      <Button type="submit" size="sm" disabled={!name.trim() || create.isPending}>
        Add tag
      </Button>
      {create.error && <span className={styles.error}>{errorText(create.error)}</span>}
    </form>
  )
}

function TagRow({ tag }: { tag: Tag }) {
  const [name, setName] = useState(tag.name)
  const [confirm, setConfirm] = useState(false)
  const update = useUpdateTag()
  const remove = useDeleteTag()

  const saveName = () => {
    if (name.trim() && name.trim() !== tag.name) update.mutate({ id: tag.id, name: name.trim() })
  }
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    saveName()
  }

  return (
    <form className={styles.tagRow} onSubmit={submit}>
      <TagDot color={tag.color} />
      <input
        className={controls.input}
        aria-label={`Name of tag ${tag.name}`}
        value={name}
        maxLength={50}
        onChange={(e) => setName(e.target.value)}
        onBlur={saveName}
      />
      <select
        className={controls.select}
        aria-label={`Color of tag ${tag.name}`}
        value={tag.color ?? ''}
        onChange={(e) => update.mutate({ id: tag.id, color: e.target.value || null })}
      >
        <option value="">No color</option>
        {tag.color && !TAG_COLORS.some((c) => c.value === tag.color) && <option value={tag.color}>{tag.color}</option>}
        {TAG_COLORS.map((c) => (
          <option key={c.value} value={c.value}>
            {c.name}
          </option>
        ))}
      </select>
      <span className={`${styles.tagCount} num`}>
        {tag.meeting_count} {tag.meeting_count === 1 ? 'meeting' : 'meetings'}
      </span>
      <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
        Delete
      </Button>
      {(update.error ?? remove.error) && <span className={styles.error}>{errorText(update.error ?? remove.error)}</span>}
      <Dialog
        open={confirm}
        title={`Delete the tag “${tag.name}”?`}
        onClose={() => setConfirm(false)}
        actions={
          <>
            <Button onClick={() => setConfirm(false)} autoFocus>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => remove.mutate(tag.id, { onSuccess: () => setConfirm(false) })}>
              Delete tag
            </Button>
          </>
        }
      >
        <p>
          It is removed from {tag.meeting_count} {tag.meeting_count === 1 ? 'meeting' : 'meetings'}. The meetings
          themselves are kept.
        </p>
      </Dialog>
    </form>
  )
}
