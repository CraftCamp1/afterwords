import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useRenameSpeaker, useTranscript } from '../../api/queries'
import type { Meeting, Speaker } from '../../api/types'
import { Button } from '../../components/Button'
import { EmptyState, ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import { formatTimestamp } from '../../lib/format'
import { markWords, type Phrase } from '../../lib/search'
import controls from '../../styles/controls.module.css'
import styles from './TranscriptTab.module.css'

interface Props {
  meeting: Meeting
  /** The segment a search hit points at: scrolled to and marked. */
  focusLine?: number | null
  searchPhrases?: readonly Phrase[]
}

export function TranscriptTab({ meeting, focusLine = null, searchPhrases = [] }: Props) {
  const transcript = useTranscript(meeting.id, true)
  const focusRef = useRef<HTMLLIElement>(null)
  const hasFocus = transcript.data?.segments.some((s) => s.id === focusLine) ?? false

  useEffect(() => {
    if (hasFocus && focusRef.current) scrollToMiddle(focusRef.current)
  }, [hasFocus])

  if (transcript.isPending) return <Loading label="Loading the transcript" />
  if (transcript.isError) return <ErrorState error={transcript.error} onRetry={() => void transcript.refetch()} />
  const { segments, speakers } = transcript.data
  if (segments.length === 0) {
    return (
      <EmptyState title="No transcript yet" flush>
        <p>
          {meeting.status === 'done' || meeting.status === 'failed'
            ? 'No speech was found in this recording.'
            : 'The transcript appears here when transcription is done.'}
        </p>
      </EmptyState>
    )
  }
  const meLabels = new Set(speakers.filter((s) => s.is_me).map((s) => s.display_name ?? s.label))

  return (
    <div className={styles.tab}>
      {speakers.length > 0 && <Speakers meetingId={meeting.id} speakers={speakers} />}
      <ol className={styles.lines}>
        {segments.map((segment, i) => {
          const previous = segments[i - 1]
          const sameSpeaker = previous?.speaker === segment.speaker
          const focused = segment.id === focusLine
          return (
            <li
              key={segment.id}
              ref={focused ? focusRef : undefined}
              data-segment={segment.id}
              className={cx(styles.line, !sameSpeaker && styles.turn, focused && styles.focused)}
              aria-current={focused ? 'true' : undefined}
            >
              <span className={cx(styles.time, 'num')}>{formatTimestamp(segment.start_ms)}</span>
              <span
                className={cx(styles.speaker, segment.speaker != null && meLabels.has(segment.speaker) && styles.me)}
                aria-hidden={sameSpeaker ? true : undefined}
              >
                {sameSpeaker ? '' : (segment.speaker ?? 'Unknown')}
              </span>
              {sameSpeaker && <span className="visually-hidden">{segment.speaker}</span>}
              <span className={styles.text}>
                {focused
                  ? markWords(segment.text, searchPhrases).map((part, j) =>
                      part.match ? <mark key={j}>{part.text}</mark> : <span key={j}>{part.text}</span>,
                    )
                  : segment.text}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Scrolls only the pane that holds the line; scrollIntoView would move the whole window too. */
function scrollToMiddle(line: HTMLElement) {
  let pane = line.parentElement
  while (pane && !/(auto|scroll)/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement
  if (!pane) return
  const offset = line.getBoundingClientRect().top - pane.getBoundingClientRect().top
  pane.scrollTop += offset - (pane.clientHeight - line.offsetHeight) / 2
}

function Speakers({ meetingId, speakers }: { meetingId: number; speakers: Speaker[] }) {
  return (
    <section className={styles.speakers} aria-labelledby="speakers-heading">
      <h2 id="speakers-heading" className={styles.speakersHeading}>
        Speakers
      </h2>
      <ul className={styles.speakerList}>
        {speakers.map((speaker) => (
          <li key={speaker.label}>
            <SpeakerName meetingId={meetingId} speaker={speaker} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function SpeakerName({ meetingId, speaker }: { meetingId: number; speaker: Speaker }) {
  const rename = useRenameSpeaker(meetingId)
  const [draft, setDraft] = useState<string | null>(null)
  const name = speaker.display_name ?? speaker.label

  if (draft == null) {
    return (
      <span className={styles.speakerItem}>
        <span className={cx(styles.speakerName, speaker.is_me && styles.me)}>{name}</span>
        {speaker.display_name && <span className={styles.originalLabel}>{speaker.label}</span>}
        <Button size="sm" variant="ghost" onClick={() => setDraft(name)} aria-label={`Rename ${name}`}>
          Rename
        </Button>
        {rename.error && <span className={styles.error}>{errorText(rename.error)}</span>}
      </span>
    )
  }

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    const value = draft.trim()
    setDraft(null)
    rename.mutate({ label: speaker.label, displayName: value && value !== speaker.label ? value : null })
  }

  return (
    <form className={styles.speakerItem} onSubmit={submit}>
      <input
        className={controls.input}
        aria-label={`New name for ${speaker.label}`}
        value={draft}
        maxLength={100}
        autoFocus
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setDraft(null)
        }}
      />
      <Button size="sm" type="submit" variant="primary">
        Save
      </Button>
      {speaker.display_name && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setDraft(null)
            rename.mutate({ label: speaker.label, displayName: null })
          }}
        >
          Use “{speaker.label}”
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
        Cancel
      </Button>
    </form>
  )
}
