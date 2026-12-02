import type { EngineName } from '../api/types'
import { CLOUD_NOTICE, ENGINES } from '../lib/engines'
import { cx } from '../lib/cx'
import { Icon } from './Icon'
import styles from './CloudNotice.module.css'

/** Says plainly what leaves the PC when the cloud engine is chosen, and that nothing does otherwise. */
export function CloudNotice({ engine, id, compact }: { engine: EngineName; id?: string; compact?: boolean }) {
  const cloud = ENGINES[engine].cloud
  return (
    <p id={id} className={cx(styles.notice, cloud && styles.cloud, compact && styles.compact)}>
      <Icon name={cloud ? 'cloud' : 'computer'} size={15} />
      <span>{cloud ? CLOUD_NOTICE : 'The summary is written on this PC. Nothing is sent anywhere.'}</span>
    </p>
  )
}
