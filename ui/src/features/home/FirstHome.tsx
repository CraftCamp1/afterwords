import { APP_NAME } from '../../lib/appName'
import { cx } from '../../lib/cx'
import styles from './FirstHome.module.css'

const STEPS = [
  ['Record', 'Start a recording when the meeting starts. Your notes go beside it.'],
  ['Transcribe', 'The speech is written out on this PC, with who said what.'],
  ['Follow up', 'You get a summary, action items and decisions to go through.'],
] as const

/** Home before the first meeting. */
export function FirstHome() {
  return (
    <section className={styles.first} aria-labelledby="first-home-title">
      <h1 id="first-home-title" className={styles.title}>
        Welcome to {APP_NAME}
      </h1>
      <p className={styles.lead}>Your meetings will appear here. Start one with New recording.</p>
      <ol className={styles.steps}>
        {STEPS.map(([name, text], i) => (
          <li key={name} className={styles.step}>
            <span className={cx(styles.number, 'num')} aria-hidden="true">
              {i + 1}
            </span>
            <span>
              <span className={styles.name}>{name}</span>
              <span className={styles.text}>{text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
