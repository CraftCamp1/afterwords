import { Icon } from '../../components/Icon'
import styles from './MeetingTopBar.module.css'

/** A menu trigger's text with a chevron, so it reads as a dropdown. */
export function TriggerText({ text }: { text: string }) {
  return (
    <>
      <span className={styles.triggerText}>{text}</span>
      <span className={styles.chevron} aria-hidden="true">
        <Icon name="chevron" size={12} />
      </span>
    </>
  )
}
