import { useEngines } from '../../api/queries'
import type { EngineName } from '../../api/types'
import { Menu } from '../../components/Menu'
import { ENGINE_LIST, ENGINES } from '../../lib/engines'
import styles from './MeetingTopBar.module.css'
import { TriggerText } from './TriggerText'

interface Props {
  value: EngineName
  onChange: (engine: EngineName) => void
  /** Name of the choice, such as "Summary engine". */
  label: string
}

/** The summary engine as a small menu; an engine that cannot run says what to set up. */
export function EngineMenu({ value, onChange, label }: Props) {
  const engines = useEngines()
  return (
    <Menu
      label={label}
      button={<TriggerText text={ENGINES[value].label} />}
      buttonLabel={`${label}: ${ENGINES[value].label}`}
      buttonClassName={styles.ghost}
      items={ENGINE_LIST.map((engine) => {
        const status = engines.data?.find((s) => s.name === engine.name)
        const unusable = status != null && !status.usable
        return {
          key: engine.name,
          label: engine.label,
          checked: engine.name === value,
          disabled: unusable && engine.name !== value,
          hint: unusable ? (engine.cloud ? (status.reason ?? 'Not ready') : 'Set up Ollama in Settings') : undefined,
          onSelect: () => onChange(engine.name),
        }
      })}
    />
  )
}
