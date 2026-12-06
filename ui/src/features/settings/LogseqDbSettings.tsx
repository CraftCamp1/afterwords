import { useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useLogseqGraph, useLogseqStatus, useLogseqToken } from '../../api/queries'
import { Button } from '../../components/Button'
import { Field } from '../../components/Field'
import { logseqStatusText } from '../../lib/logseqStatus'
import controls from '../../styles/controls.module.css'
import styles from './SettingsPage.module.css'

export function LogseqDbSettings() {
  const status = useLogseqStatus()
  const s = status.data
  return (
    <>
      {s ? (
        <>
          <ol className={styles.steps}>
            <li>In Logseq, open Settings, then Features, and turn on HTTP APIs server.</li>
            <li>Click the API button in Logseq's toolbar, add a token under Authorization tokens and start the server.</li>
            <li>Paste the token here and save it.</li>
            <li>Open the graph in Logseq and choose it here.</li>
          </ol>
          <TokenForm stored={s.token_stored === true} />
          <GraphForm chosen={s.chosen_graph} open={s.open_graph ?? null} />
        </>
      ) : status.isError ? (
        <p className={styles.error} role="alert">
          The Logseq connection could not be checked: {errorText(status.error)}
        </p>
      ) : null}
      <div className={styles.formActions}>
        {s && (
          <p className={styles.hint} role="status">
            {logseqStatusText(s)}
          </p>
        )}
        <Button type="button" size="sm" disabled={status.isFetching} onClick={() => void status.refetch()}>
          Check again
        </Button>
      </div>
    </>
  )
}

/** Write-only: the token is sent once and never read back, only whether one is stored. */
function TokenForm({ stored }: { stored: boolean }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const token = useLogseqToken()

  // reset() drops the mutation, and with it the token, from TanStack's cache; the error text is kept here.
  const send = (next: string | null) =>
    token.mutate(next, {
      onSuccess: () => {
        setValue('')
        setError(null)
        token.reset()
      },
      onError: (e) => {
        setError(errorText(e))
        token.reset()
      },
    })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (value.trim()) send(value.trim())
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <Field
        label="Logseq API token"
        hint={stored ? 'A token is stored.' : 'No token stored.'}
      >
        {(id, describedBy) => (
          <div className={styles.fieldRow}>
            <input
              id={id}
              type="password"
              className={controls.input}
              aria-describedby={describedBy}
              value={value}
              placeholder={stored ? 'Paste a new token to replace it' : undefined}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setValue(e.target.value)}
            />
            <Button type="submit" disabled={!value.trim() || token.isPending}>
              Save token
            </Button>
            {stored && (
              <Button icon="trash" variant="ghost" disabled={token.isPending} onClick={() => send(null)}>
                Remove token
              </Button>
            )}
          </div>
        )}
      </Field>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

function GraphForm({ chosen, open }: { chosen: string; open: string | null }) {
  // null while the field is not being edited: it then follows the saved graph.
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const graph = useLogseqGraph()
  const value = draft ?? chosen
  const save = (name: string) =>
    graph.mutate(name, {
      onSuccess: () => {
        setDraft(null)
        setError(null)
      },
      onError: (e) => setError(errorText(e)),
    })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    save(value.trim())
  }

  return (
    <form className={styles.form} onSubmit={submit}>
      <Field
        label="Graph to export to"
        hint="The name as Logseq shows it."
      >
        {(id, describedBy) => (
          <div className={styles.fieldRow}>
            <input
              id={id}
              className={controls.input}
              aria-describedby={describedBy}
              value={value}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button type="submit" disabled={value.trim() === chosen || graph.isPending}>
              Save graph
            </Button>
          </div>
        )}
      </Field>
      {open && open !== chosen && (
        <div className={styles.formActions}>
          <Button size="sm" disabled={graph.isPending} onClick={() => save(open)}>
            Use the open graph "{open}"
          </Button>
        </div>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
