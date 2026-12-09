import { useId, useRef } from 'react'
import { errorText } from '../../api/errors'
import { useCodeMatches, useFindCodeMatches } from '../../api/queries'
import type { CodeMatch } from '../../api/types'
import { Button } from '../../components/Button'
import { matchLocation } from '../../lib/code'
import { cx } from '../../lib/cx'
import { formatDateTime } from '../../lib/format'
import { CodeInsights } from './CodeInsights'
import styles from './CodeSection.module.css'
import head from './SectionHead.module.css'
import type { Flash } from './MeetingTopBar'

interface Props {
  meetingId: number
  /** Some job is running now, so queued code insights wait for it. */
  queueBusy: boolean
  onFlash: (flash: Flash) => void
  onError: (message: string) => void
}

/** Files and symbols for each topic of the summary, and code insights from them. */
export function CodeSection({ meetingId, queueBusy, onFlash, onError }: Props) {
  const matches = useCodeMatches(meetingId)
  const find = useFindCodeMatches(meetingId)
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()

  const data = matches.data
  if (!data || data.repo_count === 0) return null
  const none = data.topics.length === 0
  const prompt = !data.computed
    ? { text: 'Not looked up in the code yet.', action: 'Look in the code' }
    : data.stale
      ? { text: 'The summary or the code has changed.', action: 'Look again' }
      : null
  const lookAgain = () => {
    if (find.isPending) return
    find.mutate(undefined, {
      onSuccess: () => {
        // The button goes away with its line.
        window.setTimeout(() => heading.current?.focus(), 0)
      },
    })
  }

  const copy = (match: CodeMatch) => {
    navigator.clipboard.writeText(matchLocation(match)).then(
      () => onFlash({ text: 'Path copied' }),
      () => onError('Not copied: the clipboard could not be written.'),
    )
  }

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <div className={head.head}>
        <h2 ref={heading} id={headingId} className={cx(head.title, styles.heading)} tabIndex={-1}>
          Where in the code
        </h2>
        {data.computed_at && (
          <div className={head.meta}>
            <span>Looked {formatDateTime(new Date(data.computed_at))}</span>
          </div>
        )}
      </div>
      {prompt && (
        <div className={styles.stale}>
          <p>{prompt.text}</p>
          <Button size="sm" variant="accent" aria-disabled={find.isPending ? true : undefined} onClick={lookAgain}>
            {prompt.action}
          </Button>
        </div>
      )}
      {find.error && (
        <p className={styles.error} role="alert">
          Could not look in the code: {errorText(find.error)}
        </p>
      )}
      {none ? (
        !prompt && (
          <p className={styles.muted} role="status">
            Nothing in the linked folders matches the topics of this summary.
          </p>
        )
      ) : (
        data.topics.map((topic) => (
          <div key={topic.index} className={styles.topic}>
            <h3 className={styles.topicTitle}>{topic.text}</h3>
            <ul className={styles.matches}>
              {topic.matches.map((match) => {
                const location = matchLocation(match)
                return (
                  <li key={`${match.repo_id}:${location}:${match.symbol ?? ''}`} className={styles.match}>
                    <div className={styles.where}>
                      {match.symbol && (
                        <p className={styles.symbolLine}>
                          <span className={styles.symbol}>{match.symbol}</span>
                          {match.kind && <span className={styles.kind}>{match.kind}</span>}
                        </p>
                      )}
                      <p className={styles.source}>
                        <span className={styles.repo}>{match.repo_name}</span>
                        <span className={styles.path}>{location}</span>
                      </p>
                    </div>
                    <Button
                      size="sm"
                      className={styles.copy}
                      aria-label={`Copy path ${location}`}
                      onClick={() => copy(match)}
                    >
                      Copy path
                    </Button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))
      )}
      {!none && <CodeInsights meetingId={meetingId} queueBusy={queueBusy} onFlash={onFlash} onError={onError} />}
    </section>
  )
}
