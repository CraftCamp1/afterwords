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
      <h3 className={styles.subTitle}>Logseq database graph</h3>
      <p className={styles.engineText}>
        For a graph without page files. The meeting goes to Logseq through its own API server on this PC, and only
        while the chosen graph is the one open.
      </p>
      {s ? (
        <>
          <p className={styles.engineText} role="status">
            {logseqStatusText(s)}
          </p>
          <TokenForm stored={s.token_stored === true} />
          <GraphForm chosen={s.chosen_graph} open={s.open_graph ?? null} />
        </>
      ) : status.isError ? (
        <p className={styles.error} role="alert">
          The Logseq connection could not be checked: {errorText(status.error)}
        </p>
      ) : null}
      <div className={styles.formActions}>
        <Button type="button" variant="ghost" size="sm" disabled={status.isFetching} onClick={() => void status.refetch()}>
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
        hint={`${stored ? 'A token is stored.' : 'No token stored.'} You set it yourself in Logseq's API server settings. It is kept in the Windows Credential Manager.`}
      >
        {(id, describedBy) => (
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
        )}
      </Field>
      <div className={styles.formActions}>
        <Button type="submit" variant="primary" size="sm" disabled={!value.trim() || token.isPending}>
          Save token
        </Button>
        {stored && (
          <Button type="button" variant="ghost" size="sm" disabled={token.isPending} onClick={() => send(null)}>
            Remove token
          </Button>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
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
        hint="The name as Logseq shows it. Exports are refused while any other graph is open. Empty turns the export off."
      >
        {(id, describedBy) => (
          <input
            id={id}
            className={controls.input}
            aria-describedby={describedBy}
            value={value}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setDraft(e.target.value)}
          />
        )}
      </Field>
      <div className={styles.formActions}>
        <Button type="submit" variant="primary" size="sm" disabled={value.trim() === chosen || graph.isPending}>
          Save graph
        </Button>
        {open && open !== chosen && (
          <Button type="button" variant="ghost" size="sm" disabled={graph.isPending} onClick={() => save(open)}>
            Use the open graph "{open}"
          </Button>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </form>
  )
}
