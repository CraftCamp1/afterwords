import type { EngineName } from '../api/types'
import { CLOUD_NOTICE, ENGINES } from '../lib/engines'
import { Icon } from './Icon'
import styles from './CloudNotice.module.css'

/** Says plainly what leaves the PC when the cloud engine is chosen, and that nothing does otherwise. */
export function CloudNotice({ engine, id }: { engine: EngineName; id?: string }) {
  const cloud = ENGINES[engine].cloud
  return (
    <p id={id} className={styles.notice}>
      <Icon name={cloud ? 'cloud' : 'computer'} size={15} />
      <span>{cloud ? CLOUD_NOTICE : 'The summary is written on this PC. Nothing is sent anywhere.'}</span>
    </p>
  )
}
