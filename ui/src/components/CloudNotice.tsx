import { useEngines } from '../api/queries'
import type { EngineName } from '../api/types'
import { cloudNotice, findEngine, WHERE_UNCHECKED, whereUnchecked } from '../lib/engines'
import { Icon } from './Icon'
import styles from './CloudNotice.module.css'

/** Says plainly where the text goes for the chosen engine; nothing while the service is asked. */
export function CloudNotice({ engine, id }: { engine: EngineName; id?: string }) {
  const engines = useEngines()
  const status = findEngine(engines.data, engine)
  if (!status) {
    return whereUnchecked(engines) ? (
      <p id={id} className={styles.notice}>
        {WHERE_UNCHECKED}
      </p>
    ) : null
  }
  const text = cloudNotice(status)
  return (
    <p id={id} className={styles.notice}>
      <Icon name={text ? 'cloud' : 'computer'} size={15} />
      <span>{text ?? 'The summary is written on this PC. Nothing is sent anywhere.'}</span>
    </p>
  )
}
