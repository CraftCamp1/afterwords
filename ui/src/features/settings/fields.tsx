import { useState, type ReactNode } from 'react'
import { Field } from '../../components/Field'
import { cx } from '../../lib/cx'
import controls from '../../styles/controls.module.css'
import styles from './SettingsPage.module.css'

interface Base {
  label: string
  hint?: ReactNode
}

export function TextField({
  label,
  hint,
  value,
  onChange,
  onBlur,
  placeholder,
  maxLength = 300,
  after,
}: Base & {
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  placeholder?: string
  maxLength?: number
  /** A control at the end of the field, such as Choose folder. */
  after?: ReactNode
}) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <div className={styles.fieldRow}>
          <input
            id={id}
            className={controls.input}
            aria-describedby={describedBy}
            value={value}
            placeholder={placeholder}
            maxLength={maxLength}
            spellCheck={false}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onBlur}
          />
          {after}
        </div>
      )}
    </Field>
  )
}

/** Only whole numbers within min and max reach onChange; anything else shows why and is not saved. */
export function NumberField({
  label,
  hint,
  value,
  onChange,
  onBlur,
  onInvalid,
  min,
  max,
}: Base & {
  value: number
  onChange: (value: number) => void
  onBlur?: () => void
  /** The text is not a valid number: the saved value stays. */
  onInvalid?: () => void
  min: number
  max: number
}) {
  const [text, setText] = useState(String(value))
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <>
          <input
            id={id}
            type="number"
            className={`${controls.input} ${styles.number}`}
            aria-describedby={cx(describedBy, problem && `${id}-problem`) || undefined}
            aria-invalid={problem ? true : undefined}
            value={text}
            min={min}
            max={max}
            step={1}
            onChange={(e) => {
              setText(e.target.value)
              const number = e.target.valueAsNumber
              if (e.target.checkValidity() && Number.isFinite(number)) {
                setProblem(null)
                onChange(number)
              } else {
                setProblem(e.target.validationMessage || `Enter a whole number from ${min} to ${max}.`)
                onInvalid?.()
              }
            }}
            onBlur={onBlur}
          />
          {problem && (
            <p id={`${id}-problem`} className={styles.error}>
              {problem} Not saved.
            </p>
          )}
        </>
      )}
    </Field>
  )
}

export interface Option {
  value: string
  label: string
}

export function SelectField({
  label,
  hint,
  value,
  onChange,
  options,
}: Base & { value: string; onChange: (value: string) => void; options: readonly Option[] }) {
  const known = options.some((o) => o.value === value)
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <select
          id={id}
          className={controls.select}
          aria-describedby={describedBy}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {!known && <option value={value}>{value}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}
