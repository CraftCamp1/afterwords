import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, errorText } from '../../api/errors'
import { keys, testEngine, useSettings, useUpdateEngine, useUpdateSettings } from '../../api/queries'
import type { EngineName, EnginePatch, EngineStatus } from '../../api/types'
import { Advanced } from '../../components/Advanced'
import { Button } from '../../components/Button'
import { Field } from '../../components/Field'
import { Icon } from '../../components/Icon'
import { cx } from '../../lib/cx'
import { ownDisplayName, readyText, whereText } from '../../lib/engines'
import controls from '../../styles/controls.module.css'
import { KeyField } from './KeyField'
import styles from './Engines.module.css'

/** Where the text goes and whether the engine is ready, in words. */
export function EngineLines({ status }: { status: EngineStatus }) {
  const where = status.name === 'openai' && !status.base_url ? 'Sent to the address you set' : whereText(status)
  return (
    <ul className={styles.lines}>
      <li className={styles.line}>
        <Icon name={status.is_local ? 'computer' : 'cloud'} size={15} />
        <span>{where}</span>
      </li>
      <li className={cx(styles.line, !status.usable && styles.trouble)}>
        <span className={cx(styles.dot, status.usable ? styles.ready : styles.notReady)} aria-hidden="true" />
        <span>
          {readyText(status)}
          {status.usable && status.note ? ` ${status.note}` : ''}
        </span>
      </li>
    </ul>
  )
}

const EXPLAIN: Partial<Record<EngineName, string>> = {
  ollama: 'Needs a separate install: Ollama, running on this PC with the model pulled.',
}

type FieldName = keyof EnginePatch | 'ollama_url'

// Services that answer like OpenAI's API; picking one fills in the address and the name.
const PRESETS = [
  { name: 'OpenAI', url: 'https://api.openai.com/v1' },
  { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { name: 'Groq', url: 'https://api.groq.com/openai/v1' },
  { name: 'Mistral', url: 'https://api.mistral.ai/v1' },
  { name: 'LM Studio', url: 'http://localhost:1234/v1' },
] as const

/** The fields, key and test of one engine; the same in Settings and in the first-run setup. */
export function EngineSetup({ status }: { status: EngineStatus }) {
  // One polite live line per engine. A field error already shows under its field, so it is only read out.
  const [message, setMessage] = useState<{ text: string; failed: boolean; quiet?: boolean } | null>(null)
  const announce = (text: string, failed = false, quiet = false) => setMessage({ text, failed, quiet })
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({})
  const update = useUpdateEngine(status.name)
  const updateSettings = useUpdateSettings()
  const settings = useSettings()
  const [testing, setTesting] = useState(false)
  const queryClient = useQueryClient()

  const settle = (field: FieldName, error: string | null) => {
    setErrors((old) => ({ ...old, [field]: error ?? undefined }))
    if (error) announce(`Not saved: ${error}`, true, true)
    else announce('Saved.')
  }
  const problem = (field: FieldName, e: unknown) =>
    e instanceof ApiError ? (e.fields[field] ?? e.message) : errorText(e)

  const saveEngine = async (field: keyof EnginePatch, value: string | number) => {
    try {
      await update.mutateAsync({ [field]: value })
      settle(field, null)
      return true
    } catch (e) {
      settle(field, problem(field, e))
      return false
    } finally {
      // The patch may hold what was typed into the address; nothing keeps it after the answer.
      update.reset()
    }
  }

  const saveOllamaUrl = async (value: string) => {
    try {
      await updateSettings.mutateAsync({ ollama_url: value })
      settle('ollama_url', null)
      return true
    } catch (e) {
      settle('ollama_url', problem('ollama_url', e))
      return false
    }
  }

  const saveContext = (text: string) => {
    const number = Number(text)
    if (!Number.isInteger(number) || text.trim() === '') {
      settle('context_tokens', 'Enter a whole number of tokens.')
      return Promise.resolve(false)
    }
    return saveEngine('context_tokens', number)
  }

  const fillPreset = async (preset: (typeof PRESETS)[number]) => {
    if (await saveEngine('base_url', preset.url)) await saveEngine('display_name', preset.name)
  }

  const runTest = async () => {
    setTesting(true)
    announce('Testing. This can take up to 30 seconds.')
    try {
      const result = await testEngine(status.name)
      const seconds = (result.elapsed_ms / 1000).toFixed(1)
      if (result.ok) announce(`Works (${seconds} s).`)
      else announce(`Did not work: ${result.reason ?? 'no reason was given.'}`, true)
    } catch (e) {
      announce(`The test could not run: ${errorText(e)}`, true)
    } finally {
      setTesting(false)
      // A test can find what the list said was ready no longer is, or the other way round.
      void queryClient.invalidateQueries({ queryKey: keys.engines })
    }
  }

  const field = (name: FieldName, props: Omit<FieldProps, 'error' | 'onClear'>) => (
    <EngineField {...props} error={errors[name] ?? null} onClear={() => setErrors((old) => ({ ...old, [name]: undefined }))} />
  )
  const model = field('model', {
    label: 'Model',
    hint:
      status.name === 'ollama' ? 'A model you have pulled, such as qwen3:14b.' : '',
    saved: status.model,
    onSave: (v) => saveEngine('model', v),
  })
  const key = status.name === 'claude_api' || status.name === 'openai' ? (
    <KeyField status={status} name={status.name} announce={announce} />
  ) : null

  if (status.included === false) {
    return (
      <div className={styles.setup}>
        <p className={styles.status}>{readyText(status)}</p>
      </div>
    )
  }

  return (
    <div className={styles.setup}>
      {EXPLAIN[status.name] && <p className={styles.status}>{EXPLAIN[status.name]}</p>}
      {status.name === 'openai' ? (
        <>
          <div className={styles.presets} role="group" aria-label="Fill in a service">
            <span className={styles.presetsLabel}>Fill in for</span>
            {PRESETS.map((p) => (
              <Button
                key={p.name}
                size="sm"
                variant="secondary"
                aria-pressed={status.base_url === p.url}
                onClick={() => void fillPreset(p)}
              >
                {p.name === 'LM Studio' ? 'LM Studio (this PC)' : p.name}
              </Button>
            ))}
          </div>
          <div className={styles.grid}>
            {field('base_url', {
              label: 'Address',
              hint: status.key_set
                ? 'Filled in by the buttons above, or any address that answers like OpenAI. A new address needs its key again.'
                : 'Filled in by the buttons above, or any address that answers like OpenAI. Plain http only on this PC.',
              saved: status.base_url ?? '',
              placeholder: 'https://',
              onSave: (v) => saveEngine('base_url', v),
            })}
            {model}
          </div>
          {key}
          <div className={styles.grid}>
            {field('display_name', {
              label: 'Display name',
              hint: 'Shown instead of the host name. Optional.',
              saved: ownDisplayName(status),
              onSave: (v) => saveEngine('display_name', v),
            })}
            <Advanced>
              {field('context_tokens', {
                label: 'Context size (tokens)',
                hint: "The model's context window, at least 4096.",
                saved: String(status.context_tokens ?? ''),
                inputMode: 'numeric',
                onSave: saveContext,
              })}
            </Advanced>
          </div>
        </>
      ) : (
        <>
          <div className={styles.grid}>
            {model}
            {status.name === 'ollama' &&
              settings.data &&
              field('ollama_url', {
                label: 'Ollama address',
                hint: 'Must be on this PC.',
                saved: settings.data.ollama_url,
                onSave: saveOllamaUrl,
              })}
          </div>
          {key}
        </>
      )}
      <div className={styles.actions}>
        <Button size="sm" variant="secondary" aria-disabled={testing ? true : undefined} onClick={() => {
          if (!testing) void runTest()
        }}>
          {testing ? 'Testing…' : 'Test'}
        </Button>
        <p className={cx(styles.status, message?.failed && styles.statusFailed, message?.quiet && 'visually-hidden')} aria-live="polite">
          {message?.text ?? ''}
        </p>
      </div>
    </div>
  )
}

interface FieldProps {
  label: string
  hint: string
  saved: string
  error: string | null
  placeholder?: string
  inputMode?: 'numeric'
  /** Resolves true when saved; the typed text stays on screen when not. */
  onSave: (value: string) => Promise<boolean>
  onClear: () => void
}

/** Saved when left or on Enter; an error from the service shows under the field. */
function EngineField({ label, hint, saved, error, placeholder, inputMode, onSave, onClear }: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  // Enter and the blur after it would otherwise send the same value twice.
  const sending = useRef(false)
  const commit = async () => {
    if (draft === null || sending.current) return
    const value = draft.trim()
    if (value === saved.trim()) {
      setDraft(null)
      onClear()
      return
    }
    sending.current = true
    const ok = await onSave(value)
    sending.current = false
    if (ok) setDraft(null)
  }
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <>
          <input
            id={id}
            className={controls.input}
            aria-describedby={cx(describedBy, error && `${id}-error`) || undefined}
            aria-invalid={error ? true : undefined}
            value={draft ?? saved}
            placeholder={placeholder}
            inputMode={inputMode}
            maxLength={300}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void commit()
              }
            }}
          />
          {error && (
            <p id={`${id}-error`} className={styles.error}>
              {error}
            </p>
          )}
        </>
      )}
    </Field>
  )
}
