import { useId, useState } from 'react'
import { Button } from '../../components/Button'
import type { ExportContents } from '../../lib/exportContents'
import styles from './ExportForm.module.css'

export interface ExportChoice<T extends string> {
  value: T
  label: string
  disabled?: boolean
  /** Why it cannot be chosen, or where it goes. */
  hint?: string
}

const TARGET_KEY = 'meetingnotes.exportTarget'

function readTarget(): string | null {
  try {
    return window.localStorage.getItem(TARGET_KEY)
  } catch {
    return null
  }
}

function saveTarget(target: string) {
  try {
    window.localStorage.setItem(TARGET_KEY, target)
  } catch {
    // The choice then lasts until the app closes.
  }
}

function usable<T extends string>(choices: ExportChoice<T>[], wanted: string | null): T | null {
  return choices.find((c) => c.value === wanted && !c.disabled)?.value ?? choices.find((c) => !c.disabled)?.value ?? null
}

interface Props {
  contents: ExportContents
  contentChoices: ExportChoice<ExportContents>[]
  targets: ExportChoice<string>[]
  onExport: (contents: ExportContents, target: string) => void
  onCancel: () => void
}

/** What goes out and where to, in one place, with the last choices kept. */
export function ExportForm({ contents: initial, contentChoices, targets, onExport, onCancel }: Props) {
  const [wantedContents, setContents] = useState<ExportContents>(initial)
  const [wantedTarget, setTarget] = useState(readTarget)
  // Worked out on each render, as the folder checks can arrive or change while the form is open.
  const contents = usable(contentChoices, wantedContents)
  const target = usable(targets, wantedTarget)
  const ready = contents != null && target != null

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault()
        if (contents == null || target == null) return
        saveTarget(target)
        onExport(contents, target)
      }}
    >
      <Choices legend="Contains" name="contents" choices={contentChoices} value={contents} onChange={(v) => setContents(v as ExportContents)} />
      <Choices legend="To" name="target" choices={targets} value={target} onChange={setTarget} />
      <div className={styles.actions}>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="accent" type="submit" disabled={!ready} data-autofocus={ready || undefined}>
          Export
        </Button>
      </div>
    </form>
  )
}

function Choices({ legend, name, choices, value, onChange }: { legend: string; name: string; choices: ExportChoice<string>[]; value: string | null; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      {choices.map((choice) => (
        <div key={choice.value} className={styles.choice} data-disabled={choice.disabled ? true : undefined}>
          {/* The hint stays outside the label, so it is the radio's description, not part of its name. */}
          <label className={styles.label}>
            <input
              type="radio"
              name={`${id}-${name}`}
              value={choice.value}
              checked={value === choice.value}
              disabled={choice.disabled}
              aria-describedby={choice.hint ? `${id}-${choice.value}` : undefined}
              onChange={() => onChange(choice.value)}
            />
            {choice.label}
          </label>
          {choice.hint && (
            <span id={`${id}-${choice.value}`} className={styles.hint}>
              {choice.hint}
            </span>
          )}
        </div>
      ))}
    </fieldset>
  )
}
