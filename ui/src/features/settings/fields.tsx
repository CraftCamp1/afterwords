import type { ReactNode } from 'react'
import { Field } from '../../components/Field'
import controls from '../../styles/controls.module.css'

interface Base {
  label: string
  hint?: ReactNode
}

export function TextField({
  label,
  hint,
  value,
  onChange,
  placeholder,
  maxLength = 300,
}: Base & { value: string; onChange: (value: string) => void; placeholder?: string; maxLength?: number }) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <input
          id={id}
          className={controls.input}
          aria-describedby={describedBy}
          value={value}
          placeholder={placeholder}
          maxLength={maxLength}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  )
}

export function NumberField({
  label,
  hint,
  value,
  onChange,
  min,
  max,
}: Base & { value: number; onChange: (value: number) => void; min: number; max: number }) {
  return (
    <Field label={label} hint={hint}>
      {(id, describedBy) => (
        <input
          id={id}
          type="number"
          className={controls.input}
          style={{ maxWidth: 120 }}
          aria-describedby={describedBy}
          value={Number.isFinite(value) ? value : ''}
          min={min}
          max={max}
          step={1}
          onChange={(e) => onChange(e.target.valueAsNumber)}
        />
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
