import { useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useSpeakersStatus, useSpeakersToken } from '../../api/queries'
import type { Settings, SpeakerBackend } from '../../api/types'
import { Button } from '../../components/Button'
import { Checkbox } from '../../components/Checkbox'
import { Field } from '../../components/Field'
import { ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import controls from '../../styles/controls.module.css'
import { NumberField } from './fields'
import styles from './SettingsPage.module.css'
import { SettingsSection } from './SettingsSection'

export function SpeakersSettings({ settings }: { settings: Settings }) {
  return (
    <SettingsSection
      id="speakers"
      title="Speaker labels"
      settings={settings}
      keys={['label_speakers_default', 'speaker_labels_max_minutes', 'speaker_backend']}
      description="Splits the computer audio by voice on this PC, so lines say Speaker 1, Speaker 2 and so on instead of others. Your microphone is always me. Nothing about a meeting leaves this PC."
    >
      {(d) => (
        <div className={styles.grid}>
          <fieldset className={cx(styles.themes, styles.wide)}>
            <legend className={styles.sectionText}>Speaker model</legend>
            {BACKENDS.map(({ value, label }) => (
              <label key={value} className={styles.radio}>
                <input
                  type="radio"
                  className={controls.radio}
                  name="speaker_backend"
                  checked={d.get('speaker_backend') === value}
                  onChange={() => d.choose('speaker_backend', value)}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <p className={cx(styles.hint, styles.wide)}>
            Built in is the default, also on a PC that used pyannote before. pyannote is still here: choose it above to
            switch back. A saved token and downloaded pyannote models are kept.
          </p>
          <div className={styles.wide}>
            <SpeakersStatusPanel />
          </div>
          <div className={styles.wide}>
            <Checkbox
              label="Label speakers in new meetings"
              hint="Each meeting can still turn it on or off. Labelling adds processing time."
              checked={d.get('label_speakers_default')}
              onChange={(v) => d.choose('label_speakers_default', v)}
            />
          </div>
          <NumberField
            label="Longest computer audio to label (minutes)"
            hint="Longer meetings are processed without labels and say why."
            value={d.get('speaker_labels_max_minutes')}
            onChange={(v) => d.set('speaker_labels_max_minutes', v)}
            onBlur={d.commit}
            onInvalid={() => d.discard('speaker_labels_max_minutes')}
            min={1}
            max={600}
          />
        </div>
      )}
    </SettingsSection>
  )
}

const BACKENDS: readonly { value: SpeakerBackend; label: string }[] = [
  { value: 'sherpa-onnx', label: 'Built in (no account)' },
  { value: 'pyannote', label: 'pyannote (needs a Hugging Face account)' },
]

function SpeakersStatusPanel() {
  const status = useSpeakersStatus()
  if (status.isPending) return <Loading label="Checking speaker labels" />
  if (status.isError) return <ErrorState title="Speaker label status unknown" error={status.error} />
  const s = status.data
  if (s.backend === 'sherpa-onnx') {
    return (
      <div className={styles.engines}>
        <div className={styles.engine}>
          <span className={cx(styles.dot, s.usable ? styles.ready : styles.notReady)} aria-hidden="true" />
          <div>
            <p className={styles.engineName}>
              Built in<span className={styles.engineModel}>{s.model}</span>
            </p>
            <p className={styles.engineText}>
              {s.usable ? 'Ready.' : 'Not ready.'} {s.reason ?? s.note ?? ''}
            </p>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div className={styles.engines}>
      <div className={styles.engine}>
        <span className={cx(styles.dot, s.usable ? styles.ready : styles.notReady)} aria-hidden="true" />
        <div>
          <p className={styles.engineName}>
            pyannote<span className={styles.engineModel}>{s.model}</span>
          </p>
          <p className={styles.engineText}>
            {s.usable ? 'Ready.' : 'Not ready.'} {s.reason ?? s.note ?? ''}
          </p>
          {s.model_pages.length > 0 && (
            <p className={styles.engineText}>
              Accept the model terms at: {s.model_pages.join(', ')}
            </p>
          )}
          <p className={styles.engineText}>Create a read token at: {s.token_page}</p>
        </div>
      </div>
      <TokenForm tokenSet={s.token_set} />
    </div>
  )
}

/** Write-only: the token is sent once and never read back, only whether one is set. */
function TokenForm({ tokenSet }: { tokenSet: boolean }) {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const token = useSpeakersToken()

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
        label="Hugging Face token"
        hint={
          tokenSet
            ? 'A token is set. It is kept in the Windows Credential Manager and used only to download the models.'
            : 'No token set. It is kept in the Windows Credential Manager and used only to download the models.'
        }
      >
        {(id, describedBy) => (
          <input
            id={id}
            type="password"
            className={controls.input}
            aria-describedby={describedBy}
            value={value}
            placeholder={tokenSet ? 'Paste a new token to replace it' : 'hf_…'}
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
        {tokenSet && (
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
