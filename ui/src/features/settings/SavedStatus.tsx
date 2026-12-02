import { errorText } from '../../api/errors'
import styles from './SettingsPage.module.css'

export function SavedStatus({ saved, error }: { saved: boolean; error: unknown }) {
  return (
    <span className={error ? styles.error : styles.saved} aria-live="polite">
      {error ? `Not saved: ${errorText(error)}` : saved ? 'Saved' : ''}
    </span>
  )
}
