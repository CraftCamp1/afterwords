import { useRef, useState, type SubmitEvent } from 'react'
import { ApiError, errorText } from '../../api/errors'
import { useAddCodeRepo, useCodeRepos, useIndexCodeRepo, useRemoveCodeRepo, useUpdateSettings } from '../../api/queries'
import type { CodeRepo, Settings } from '../../api/types'
import { Button } from '../../components/Button'
import { Checkbox } from '../../components/Checkbox'
import { Field } from '../../components/Field'
import floating from '../../components/Floating.module.css'
import { Popover } from '../../components/Popover'
import { ProgressBar } from '../../components/ProgressBar'
import { ErrorState, Loading } from '../../components/States'
import { cleanFolder, repoChangeText, repoCounts, repoStateText } from '../../lib/code'
import { cx } from '../../lib/cx'
import { formatDateTime } from '../../lib/format'
import controls from '../../styles/controls.module.css'
import bar from '../meeting/MeetingTopBar.module.css'
import { ChooseFolder } from './ChooseFolder'
import styles from './SettingsPage.module.css'
import { isLinux } from '../../lib/system'

export function CodeSettings({ settings }: { settings: Settings }) {
  const repos = useCodeRepos()
  const update = useUpdateSettings()
  const heading = useRef<HTMLHeadingElement>(null)
  const [message, setMessage] = useState('')

  // Structural sharing keeps the same list while a poll finds nothing new, so this runs only on a change.
  const [seen, setSeen] = useState(repos.data)
  if (repos.data !== seen) {
    if (seen && repos.data) {
      const text = repos.data
        .map((repo) => repoChangeText(seen.find((r) => r.id === repo.id), repo))
        .filter(Boolean)
        .join(' ')
      if (text) setMessage(text)
    }
    setSeen(repos.data)
  }

  return (
    <section id="code" className={styles.section} aria-labelledby="code-title">
      <h2 ref={heading} id="code-title" className={styles.sectionTitle} tabIndex={-1}>
        Code
      </h2>
      <p className={styles.sectionText}>
        Repo folders, matched against your meetings. The index stays on this PC.
      </p>
      <Checkbox
        label="Show the Code tab on meetings"
        hint="Shown while a folder is linked. Turning it off keeps the folders."
        checked={settings.code_tab}
        disabled={update.isPending}
        onChange={(code_tab) => update.mutate({ code_tab })}
      />
      {update.isError && (
        <p className={styles.warning} role="alert">
          {errorText(update.error)}
        </p>
      )}
      {repos.isPending && <Loading label="Loading the linked folders" />}
      {repos.isError && <ErrorState error={repos.error} onRetry={() => void repos.refetch()} />}
      {repos.data && repos.data.length > 0 && (
        <ul className={styles.repos} aria-label="Linked folders">
          {repos.data.map((repo) => (
            <li key={repo.id}>
              <RepoRow
                repo={repo}
                onRemoved={() => {
                  setMessage(`${repo.name} removed. The folder itself was not touched.`)
                  heading.current?.focus()
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {repos.data?.length === 0 && <p className={styles.hint}>No folders linked yet.</p>}
      <p className="visually-hidden" role="status">
        {message}
      </p>
      <AddRepo />
    </section>
  )
}

function RepoRow({ repo, onRemoved }: { repo: CodeRepo; onRemoved: () => void }) {
  const index = useIndexCodeRepo()
  const remove = useRemoveCodeRepo()
  const [confirming, setConfirming] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const indexing = repo.index_state === 'indexing'
  const trouble = repo.index_state === 'missing' || repo.index_state === 'failed'

  const close = () => {
    setConfirming(false)
    removeButton.current?.focus()
  }

  return (
    <div className={styles.repo}>
      <div className={styles.repoText}>
        <p className={styles.repoName}>
          {repo.name}
        </p>
        <p className={styles.repoPath}>{repo.path}</p>
        <p className={cx(styles.repoState, trouble && styles.repoTrouble)}>{repoStateText(repo)}</p>
        {indexing ? (
          <div className={styles.repoProgress}>
            <ProgressBar value={repo.index_progress ?? 0} label={`Indexing ${repo.name}`} working={repo.index_progress == null} />
          </div>
        ) : (
          <p className={cx(styles.hint, 'num')}>
            {repo.last_indexed_at
              ? `${repoCounts(repo)}, last indexed ${formatDateTime(new Date(repo.last_indexed_at))}.`
              : 'Nothing indexed yet.'}
            {repo.truncated && ' The folder has more files than are indexed.'}
          </p>
        )}
        {index.error && <p className={styles.error}>Not started: {errorText(index.error)}</p>}
      </div>
      <div className={styles.repoActions}>
        <Button
          size="sm"
          variant="secondary"
          aria-label={`Index again: ${repo.name}`}
          aria-disabled={indexing || index.isPending ? true : undefined}
          onClick={() => {
            if (!indexing && !index.isPending) index.mutate(repo.id)
          }}
        >
          Index again
        </Button>
        <div className={floating.anchor} ref={anchor}>
          <Button
            icon="trash"
            ref={removeButton}
            size="sm"
            variant="ghost"
            aria-label={`Remove ${repo.name}`}
            aria-haspopup="dialog"
            aria-expanded={confirming}
            onClick={() => setConfirming(!confirming)}
          >
            Remove
          </Button>
          {confirming && (
            <Popover label={`Remove ${repo.name}?`} anchor={anchor} trigger={removeButton} align="end" onClose={() => setConfirming(false)}>
              <div className={bar.confirm}>
                <p className={bar.confirmTitle}>Remove {repo.name}?</p>
                <p className={bar.confirmText}>
                  Only the index and its matches are removed. The folder and its files stay as they are.
                </p>
                {remove.error && (
                  <p className={styles.error} role="alert">
                    Not removed: {errorText(remove.error)}
                  </p>
                )}
                <div className={bar.confirmActions}>
                  <Button size="sm" variant="ghost" data-autofocus onClick={close}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(repo.id, { onSuccess: onRemoved })}
                  >
                    Remove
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

interface Problems {
  path?: string
  name?: string
  other?: string
}

function problems(error: unknown): Problems {
  if (!(error instanceof ApiError)) return error ? { other: errorText(error) } : {}
  // Every 409 is about the folder: missing, a root, a share, linked already or the app's own.
  if (error.status === 409) return { path: error.message }
  const { path, name } = error.fields
  return path || name ? { path, name } : { other: error.message }
}

function AddRepo() {
  const add = useAddCodeRepo()
  const [path, setPath] = useState('')
  const [name, setName] = useState('')
  const [empty, setEmpty] = useState(false)
  const found = problems(add.error)
  const pathProblem = empty ? "Write the folder's full path." : found.path

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    const folder = cleanFolder(path)
    if (!folder) {
      setEmpty(true)
      return
    }
    add.mutate(
      { path: folder, name: name.trim() || null, index: true },
      {
        onSuccess: () => {
          setPath('')
          setName('')
        },
      },
    )
  }

  const edit = (set: (value: string) => void) => (value: string) => {
    set(value)
    setEmpty(false)
    add.reset()
  }

  return (
    <form className={styles.repoForm} onSubmit={submit} noValidate>
      <h3 className={styles.subTitle}>Link a folder</h3>
      <Field
        label="Folder"
        hint={
          pathProblem ? (
            <span className={styles.error} role="alert">
              {pathProblem}
            </span>
          ) : (
            isLinux() ? 'The full path on this PC.' : 'The full path on this PC, typed or pasted from Explorer (Copy as path).'
          )
        }
      >
        {(id, describedBy) => (
          <div className={styles.fieldRow}>
            <input
              id={id}
              className={controls.input}
              aria-describedby={describedBy}
              aria-invalid={pathProblem ? true : undefined}
              value={path}
              placeholder="C:\code\my-project"
              maxLength={500}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => edit(setPath)(e.target.value)}
            />
            <ChooseFolder start={path} onPick={edit(setPath)} />
          </div>
        )}
      </Field>
      <div className={styles.repoFormRow}>
        <Field
          label="Name (optional)"
          hint={
            found.name ? (
              <span className={styles.error} role="alert">
                {found.name}
              </span>
            ) : (
              'The folder name when empty.'
            )
          }
        >
          {(id, describedBy) => (
            <input
              id={id}
              className={controls.input}
              aria-describedby={describedBy}
              aria-invalid={found.name ? true : undefined}
              value={name}
              maxLength={100}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => edit(setName)(e.target.value)}
            />
          )}
        </Field>
      </div>
      <div className={styles.formActions}>
        <Button type="submit" variant="secondary" disabled={add.isPending}>
          {add.isPending ? 'Linking…' : 'Link folder'}
        </Button>
        {found.other && (
          <span className={styles.error} role="alert">
            Not linked: {found.other}
          </span>
        )}
      </div>
    </form>
  )
}
