import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useMeeting, useRenameSpeaker, useTranscript } from '../../api/queries'
import type { Job, Meeting, Speaker } from '../../api/types'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import { formatTimestamp } from '../../lib/format'
import { markWords, type Phrase } from '../../lib/search'
import { meetingState } from '../../lib/status'
import controls from '../../styles/controls.module.css'
import { SpeakerLabels } from './SpeakerLabels'
import styles from './TranscriptDrawer.module.css'
import { TRANSCRIPT_TOGGLE_ID } from './transcriptToggle'

interface Props {
  meetingId: number
  /** The segment a search hit points at: scrolled to and marked. */
  focusLine: number | null
  searchPhrases: readonly Phrase[]
  liveJob: Job | undefined
  /** Lies over the page (narrow window) instead of beside it. */
  overlay: boolean
  onClose: () => void
}

export function TranscriptDrawer({ meetingId, focusLine, searchPhrases, liveJob, overlay, onClose }: Props) {
  const detail = useMeeting(meetingId)
  const ref = useRef<HTMLElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  const meeting = detail.data?.meeting
  const ready = meeting != null

  // Over the page it takes focus when it opens, and a click on the page closes it.
  useEffect(() => {
    if (!overlay || !ready) return
    ref.current?.querySelector<HTMLElement>('[data-close]')?.focus()
    const onDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || ref.current?.contains(event.target)) return
      if (document.getElementById(TRANSCRIPT_TOGGLE_ID)?.contains(event.target)) return
      onCloseRef.current()
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [overlay, ready])

  if (!meeting) return null
  const recording = meeting.status === 'recording'
  const close = () => {
    onClose()
    document.getElementById(TRANSCRIPT_TOGGLE_ID)?.focus()
  }
  return (
    <aside
      ref={ref}
      className={styles.drawer}
      aria-label="Transcript"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented || !overlay) return
        event.preventDefault()
        close()
      }}
    >
      <Content
        meeting={meeting}
        recording={recording}
        focusLine={focusLine}
        searchPhrases={searchPhrases}
        liveJob={liveJob}
        onClose={close}
      />
    </aside>
  )
}

function Content({
  meeting,
  recording,
  focusLine,
  searchPhrases,
  liveJob,
  onClose,
}: Omit<Props, 'meetingId' | 'overlay'> & { meeting: Meeting; recording: boolean }) {
  const transcript = useTranscript(meeting.id, !recording)
  const state = meetingState(meeting, liveJob)
  const speakers = transcript.data?.speakers ?? []

  return (
    <>
      <div className={styles.header}>
        <h2 className={styles.title}>{recording ? 'Live transcript' : 'Transcript'}</h2>
        {speakers.length > 0 && (
          <span className={cx(styles.count, 'num')}>
            {speakers.length} {speakers.length === 1 ? 'speaker' : 'speakers'}
          </span>
        )}
        <button type="button" data-close className={cx(styles.close, 'press')} aria-label="Close the transcript" onClick={onClose}>
          <Icon name="close" size={15} />
        </button>
      </div>
      <div className={styles.scroll}>
        <div className={styles.speakers}>
          <SpeakerLabels meeting={meeting} state={state} />
          {speakers.length > 0 && <SpeakerNames meetingId={meeting.id} speakers={speakers} />}
        </div>
        {recording ? (
          <p className={styles.note}>The transcript is written after you stop recording.</p>
        ) : transcript.isPending ? (
          <Loading label="Loading the transcript" />
        ) : transcript.isError ? (
          <ErrorState error={transcript.error} onRetry={() => void transcript.refetch()} />
        ) : transcript.data.segments.length === 0 ? (
          <p className={styles.note}>
            {meeting.status === 'done' || meeting.status === 'failed' || state.kind === 'comparing'
              ? 'No speech was found in this recording.'
              : 'The transcript appears here when transcription is done.'}
          </p>
        ) : (
          <Lines segments={transcript.data.segments} focusLine={focusLine} searchPhrases={searchPhrases} />
        )}
      </div>
    </>
  )
}

function Lines({
  segments,
  focusLine,
  searchPhrases,
}: {
  segments: { id: number; start_ms: number; text: string; speaker: string | null }[]
  focusLine: number | null
  searchPhrases: readonly Phrase[]
}) {
  const focusRef = useRef<HTMLLIElement>(null)
  const hasFocus = segments.some((s) => s.id === focusLine)

  // Again for each new line: a comparison's chips open lines of the same meeting one after another.
  useEffect(() => {
    if (hasFocus && focusRef.current) scrollToMiddle(focusRef.current)
  }, [hasFocus, focusLine])

  return (
    <ol className={styles.lines}>
      {segments.map((segment, i) => {
        const sameSpeaker = segments[i - 1]?.speaker === segment.speaker
        const focused = segment.id === focusLine
        return (
          <li
            key={segment.id}
            ref={focused ? focusRef : undefined}
            data-segment={segment.id}
            className={cx(styles.line, focused && styles.focused)}
            aria-current={focused ? 'true' : undefined}
          >
            <div className={styles.lineHead}>
              {sameSpeaker ? (
                <span className="visually-hidden">{segment.speaker ?? 'Unknown'}</span>
              ) : (
                <span className={styles.speaker}>{segment.speaker ?? 'Unknown'}</span>
              )}
              <span className={cx(styles.time, 'num')}>{formatTimestamp(segment.start_ms)}</span>
            </div>
            <div className={styles.text}>
              {searchPhrases.length > 0
                ? markWords(segment.text, searchPhrases).map((part, j) =>
                    part.match ? <mark key={j}>{part.text}</mark> : <span key={j}>{part.text}</span>,
                  )
                : segment.text}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** Scrolls only the drawer; scrollIntoView would move the whole window too. */
function scrollToMiddle(line: HTMLElement) {
  let pane = line.parentElement
  while (pane && !/(auto|scroll)/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement
  if (!pane) return
  const offset = line.getBoundingClientRect().top - pane.getBoundingClientRect().top
  pane.scrollTop += offset - (pane.clientHeight - line.offsetHeight) / 2
}

function SpeakerNames({ meetingId, speakers }: { meetingId: number; speakers: Speaker[] }) {
  return (
    <ul className={styles.speakerList} aria-label="Speakers">
      {speakers.map((speaker) => (
        <li key={speaker.label}>
          <SpeakerName meetingId={meetingId} speaker={speaker} />
        </li>
      ))}
    </ul>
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
    <form className={styles.renameForm} onSubmit={submit}>
      <input
        className={controls.input}
        aria-label={`New name for ${speaker.label}`}
        value={draft}
        maxLength={100}
        autoFocus
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            // Handled here, so the drawer stays open.
            e.preventDefault()
            setDraft(null)
          }
        }}
      />
      <div className={styles.renameActions}>
        <Button size="sm" type="submit" variant="accent">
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
      </div>
    </form>
  )
}
