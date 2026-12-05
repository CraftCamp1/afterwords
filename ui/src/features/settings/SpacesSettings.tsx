import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useCreateSpace, useDeleteSpace, useSpaces, useUpdateSettings, useUpdateSpace } from '../../api/queries'
import type { SpaceInfo } from '../../api/types'
import { Button } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import { ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import { useSavedFlash } from '../../lib/useSavedFlash'
import controls from '../../styles/controls.module.css'
import { ChooseFolder } from './ChooseFolder'
import { SelectField, TextField } from './fields'
import { SavedStatus } from './SavedStatus'
import styles from './SettingsPage.module.css'

const MAX_NAME = 40
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function SpacesSettings() {
  const spaces = useSpaces()
  const settings = useUpdateSettings()
  const saved = useSavedFlash()
  const heading = useRef<HTMLHeadingElement>(null)
  const [removed, setRemoved] = useState<{ name: string } | null>(null)
  // Runs once the dialog has left the page; its row goes when the list comes back.
  useEffect(() => {
    if (removed) heading.current?.focus()
  }, [removed])
  return (
    <section id="spaces" className={styles.section} aria-labelledby="spaces-title">
      <div className={styles.sectionHead}>
        <h2 ref={heading} id="spaces-title" className={styles.sectionTitle} tabIndex={-1}>
          Spaces
        </h2>
        <SavedStatus saved={saved.visible} error={settings.error} />
      </div>
      <p className={styles.sectionText}>
        A space keeps a set of meetings apart, with its own linked code and its own export folder. A new meeting goes to
        the default space.
      </p>
      {spaces.isPending && <Loading label="Loading spaces" />}
      {spaces.isError && <ErrorState error={spaces.error} onRetry={() => void spaces.refetch()} />}
      {spaces.data && (
        <ul className={styles.repos}>
          {spaces.data.map((space) => (
            <li key={space.key}>
              <SpaceRow
                space={space}
                others={spaces.data.filter((s) => s.key !== space.key)}
                onSaved={saved.show}
                onRemoved={() => setRemoved({ name: space.name })}
                makeDefault={(then) =>
                  settings.mutate(
                    { default_space: space.key },
                    {
                      onSuccess: () => {
                        saved.show()
                        then()
                      },
                    },
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}
      <p className="visually-hidden" role="status">
        {removed ? `${removed.name} removed.` : ''}
      </p>
      <NewSpace />
    </section>
  )
}

function NewSpace() {
  const [name, setName] = useState('')
  const create = useCreateSpace()

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (!name.trim()) return
    create.mutate(name.trim(), { onSuccess: () => setName('') })
  }

  return (
    <form className={styles.newTag} onSubmit={submit}>
      <input
        className={controls.input}
        aria-label="New space name"
        placeholder="New space"
        value={name}
        maxLength={MAX_NAME}
        onChange={(e) => {
          create.reset()
          setName(e.target.value)
        }}
      />
      <Button type="submit" size="sm" variant="secondary" disabled={!name.trim() || create.isPending}>
        Add space
      </Button>
      {create.error && (
        <span className={styles.error} role="alert">
          {errorText(create.error)}
        </span>
      )}
    </form>
  )
}

interface RowProps {
  space: SpaceInfo
  others: SpaceInfo[]
  onSaved: () => void
  onRemoved: () => void
  makeDefault: (then: () => void) => void
}

const focusAction = (box: HTMLElement | null, action: string) =>
  box?.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)?.focus()

function SpaceRow({ space, others, onSaved, onRemoved, makeDefault }: RowProps) {
  const [open, setOpen] = useState<'rename' | 'folder' | 'remove' | null>(null)
  const buttons = useRef<HTMLDivElement>(null)
  const returnTo = useRef<string | null>(null)
  // Back to the button that opened the dialog once it has left the page: until then the rest is inert.
  useEffect(() => {
    if (open !== null || returnTo.current === null) return
    focusAction(buttons.current, returnTo.current)
    returnTo.current = null
  }, [open])
  const close = (from: string) => {
    returnTo.current = from
    setOpen(null)
  }
  const done = (from: string) => {
    onSaved()
    close(from)
  }
  const holds = [count(space.meeting_count, 'meeting', 'meetings')]
  if (space.repo_count > 0) holds.push(count(space.repo_count, 'linked repo', 'linked repos'))

  return (
    <div className={styles.repo}>
      <div className={cx(styles.repoText, styles.spaceText)}>
        <p className={styles.repoName}>
          {space.name}
          {space.is_default && <span className={styles.repoSpace}>Default</span>}
        </p>
        <p className={`${styles.hint} num`}>{holds.join(', ')}</p>
        <p className={styles.repoPath}>Exports to {space.folder}</p>
      </div>
      <div className={styles.repoActions} ref={buttons}>
        {!space.is_default && (
          <Button
            size="sm"
            variant="ghost"
            // This button goes away, so focus moves on to the next one.
            onClick={() => makeDefault(() => focusAction(buttons.current, 'rename'))}
            aria-label={`Make ${space.name} the default space`}
          >
            Make default
          </Button>
        )}
        <Button size="sm" variant="ghost" data-action="rename" onClick={() => setOpen('rename')} aria-label={`Rename the space ${space.name}`}>
          Rename
        </Button>
        <Button size="sm" variant="ghost" data-action="folder" onClick={() => setOpen('folder')} aria-label={`Export folder of the space ${space.name}`}>
          Folder
        </Button>
        {others.length > 0 && (
          <Button size="sm" variant="ghost" data-action="remove" onClick={() => setOpen('remove')} aria-label={`Remove the space ${space.name}`}>
            Remove
          </Button>
        )}
      </div>
      {open === 'rename' && <RenameDialog space={space} onClose={() => close('rename')} onDone={() => done('rename')} />}
      {open === 'folder' && <FolderDialog space={space} onClose={() => close('folder')} onDone={() => done('folder')} />}
      {open === 'remove' && (
        <RemoveDialog
          space={space}
          others={others}
          onClose={() => close('remove')}
          onRemoved={() => {
            setOpen(null)
            onRemoved()
          }}
        />
      )}
    </div>
  )
}

interface DialogProps {
  space: SpaceInfo
  onClose: () => void
  onDone: () => void
}

function RenameDialog({ space, onClose, onDone }: DialogProps) {
  const [name, setName] = useState(space.name)
  const update = useUpdateSpace()
  const formId = `rename-space-${space.key}`
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    const next = name.trim()
    if (!next) return
    if (next === space.name) onClose()
    else update.mutate({ key: space.key, name: next }, { onSuccess: onDone })
  }
  return (
    <Dialog
      open
      title={`Rename the space “${space.name}”`}
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={!name.trim() || update.isPending}>
            Rename
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <TextField
          label="Name"
          hint={
            space.export_dir
              ? undefined
              : 'New exports go to a folder with the new name. Files already exported stay where they are.'
          }
          value={name}
          maxLength={MAX_NAME}
          onChange={(v) => {
            update.reset()
            setName(v)
          }}
        />
      </form>
      {update.error && (
        <p className={styles.error} role="alert">
          {errorText(update.error)}
        </p>
      )}
    </Dialog>
  )
}

function FolderDialog({ space, onClose, onDone }: DialogProps) {
  const [folder, setFolder] = useState(space.export_dir)
  const update = useUpdateSpace()
  const formId = `folder-space-${space.key}`
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    const next = folder.trim()
    if (next === space.export_dir) onClose()
    else update.mutate({ key: space.key, export_dir: next }, { onSuccess: onDone })
  }
  const change = (value: string) => {
    update.reset()
    setFolder(value)
  }
  return (
    <Dialog
      open
      title={`Export folder for “${space.name}”`}
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="primary" disabled={update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <TextField
          label="Folder for this space's Markdown files"
          hint="Empty uses a folder named after the space in the export folder. Files already exported stay where they are."
          value={folder}
          onChange={change}
          after={<ChooseFolder start={folder || space.folder} onPick={change} />}
        />
      </form>
      {update.error && (
        <p className={styles.error} role="alert">
          {errorText(update.error)}
        </p>
      )}
    </Dialog>
  )
}

interface RemoveProps {
  space: SpaceInfo
  others: SpaceInfo[]
  onClose: () => void
  onRemoved: () => void
}

function RemoveDialog({ space, others, onClose, onRemoved }: RemoveProps) {
  const remove = useDeleteSpace()
  const [moveTo, setMoveTo] = useState(others.find((s) => s.is_default)?.key ?? others[0]?.key ?? '')
  const empty = space.meeting_count === 0 && space.repo_count === 0
  const moving = [
    space.meeting_count > 0 ? count(space.meeting_count, 'meeting', 'meetings') : null,
    space.repo_count > 0 ? count(space.repo_count, 'linked repo', 'linked repos') : null,
  ].filter((part) => part != null)
  const several = space.meeting_count + space.repo_count > 1
  return (
    <Dialog
      open
      title={`Remove the space “${space.name}”?`}
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} autoFocus>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={remove.isPending || !moveTo}
            onClick={() => remove.mutate({ key: space.key, moveTo }, { onSuccess: onRemoved })}
          >
            {empty ? 'Remove' : 'Move and remove'}
          </Button>
        </>
      }
    >
      {empty ? (
        <p>It has no meetings and no linked repos.</p>
      ) : (
        <div className={styles.dialogFields}>
          <p>
            Its {moving.join(' and ')} {several ? 'are' : 'is'} kept. Files already exported stay where they are.
          </p>
          <SelectField
            label={`Move ${several ? 'them' : 'it'} to`}
            value={moveTo}
            onChange={setMoveTo}
            options={others.map((s) => ({ value: s.key, label: s.name }))}
          />
        </div>
      )}
      {remove.error && (
        <p className={styles.error} role="alert">
          {errorText(remove.error)}
        </p>
      )}
    </Dialog>
  )
}
