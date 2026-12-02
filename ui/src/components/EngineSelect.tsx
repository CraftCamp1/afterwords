import { useEngines } from '../api/queries'
import type { EngineName } from '../api/types'
import { ENGINE_LIST } from '../lib/engines'
import controls from '../styles/controls.module.css'

interface Props {
  id?: string
  value: EngineName
  onChange: (engine: EngineName) => void
  disabled?: boolean
  describedBy?: string
  ariaLabel?: string
}

/** Engine picker; an engine that cannot run now says so in its option. */
export function EngineSelect({ id, value, onChange, disabled, describedBy, ariaLabel }: Props) {
  const engines = useEngines()
  return (
    <select
      id={id}
      className={controls.select}
      value={value}
      disabled={disabled}
      aria-describedby={describedBy}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value === 'claude' ? 'claude' : 'ollama')}
    >
      {ENGINE_LIST.map((engine) => {
        const status = engines.data?.find((s) => s.name === engine.name)
        return (
          <option key={engine.name} value={engine.name}>
            {engine.label}
            {status && !status.usable ? ' (not ready)' : ''}
          </option>
        )
      })}
    </select>
  )
}
