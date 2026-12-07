import { Fragment, useEffect, useMemo, useRef, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useMeeting, usePlaySpeakerClip, useRemoveSpeaker, useRenameSpeaker, useTranscript } from '../../api/queries'
import type { Job, Meeting, Speaker } from '../../api/types'
import { Button } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import { Icon } from '../../components/Icon'
import { ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import { formatTimestamp } from '../../lib/format'
import { markWords, type Phrase } from '../../lib/search'
import { isRemovable } from '../../lib/speakers'
import { meetingState } from '../../lib/status'
import { paragraphs, type Line } from '../../lib/transcript'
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
            {speakers.length} {speakers.length === 1 ? 'participant' : 'participants'}
          </span>
        )}
        <button type="button" data-close className={cx(styles.close, 'press')} aria-label="Close the transcript" onClick={onClose}>
          <Icon name="close" size={15} />
        </button>
      </div>
      <div className={styles.scroll}>
        <div className={styles.speakers}>
          {speakers.length > 0 && (
            <>
              <h3 className={styles.speakersTitle}>Participants</h3>
              <SpeakerNames meetingId={meeting.id} speakers={speakers} />
            </>
          )}
          <SpeakerLabels meeting={meeting} state={state} />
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
  segments: readonly Line[]
  focusLine: number | null
  searchPhrases: readonly Phrase[]
}) {
  const focusRef = useRef<HTMLSpanElement>(null)
  const hasFocus = segments.some((s) => s.id === focusLine)
  const groups = useMemo(() => paragraphs(segments), [segments])

  // Again for each new line: a comparison's chips open lines of the same meeting one after another.
  useEffect(() => {
    if (hasFocus && focusRef.current) scrollToMiddle(focusRef.current)
  }, [hasFocus, focusLine])

  return (
    <ol className={styles.lines}>
      {groups.map((group, i) => {
        const sameSpeaker = groups[i - 1]?.speaker === group.speaker
        const focused = group.lines.some((l) => l.id === focusLine)
        return (
          <li
            key={group.lines[0]?.id}
            className={cx(styles.line, focused && styles.focused)}
            aria-current={focused ? 'true' : undefined}
          >
            <div className={styles.lineHead}>
              {sameSpeaker ? (
                <span className="visually-hidden">{group.speaker ?? 'Unknown'}</span>
              ) : (
                <span className={styles.speaker}>{group.speaker ?? 'Unknown'}</span>
              )}
              <span className={cx(styles.time, 'num')}>{formatTimestamp(group.start_ms)}</span>
            </div>
            <div className={styles.text}>
              {group.lines.map((line, j) => (
                <Fragment key={line.id}>
                  {j > 0 && ' '}
                  <span
                    ref={line.id === focusLine ? focusRef : undefined}
                    data-segment={line.id}
                    className={line.id === focusLine && group.lines.length > 1 ? styles.cited : undefined}
                  >
                    {searchPhrases.length > 0
                      ? markWords(line.text, searchPhrases).map((part, k) =>
                          part.match ? <mark key={k}>{part.text}</mark> : <span key={k}>{part.text}</span>,
                        )
                      : line.text}
                  </span>
                </Fragment>
              ))}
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

export function SpeakerNames({ meetingId, speakers }: { meetingId: number; speakers: Speaker[] }) {
  return (
    <ul className={styles.speakerList} aria-label="Participants">
      {speakers.map((speaker) => (
        <li key={speaker.label}>
          <SpeakerName meetingId={meetingId} speaker={speaker} />
        </li>
      ))}
    </ul>
  )
}

/** Asks first: the lines of a removed speaker go back to "others". */
export function RemoveSpeakerDialog({ meetingId, speaker, onClose }: { meetingId: number; speaker: Speaker; onClose: () => void }) {
  const remove = useRemoveSpeaker(meetingId)
  return (
    <Dialog
      open
      title={`Remove “${speaker.display_name ?? speaker.label}”?`}
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} autoFocus>
            Cancel
          </Button>
          <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate(speaker.label, { onSuccess: onClose })}>
            {remove.isPending ? 'Removing…' : 'Remove'}
          </Button>
        </>
      }
    >
      <p>Their lines go back to “others”. The summary stays as it is.</p>
      {remove.error && (
        <p className={styles.error} role="alert">
          {errorText(remove.error)}
        </p>
      )}
    </Dialog>
  )
}

function SpeakerName({ meetingId, speaker }: { meetingId: number; speaker: Speaker }) {
  const rename = useRenameSpeaker(meetingId)
  const remove = useRemoveSpeaker(meetingId)
  const play = usePlaySpeakerClip(meetingId)
  const hasAudio = useMeeting(meetingId).data?.meeting.has_audio ?? false
  const [draft, setDraft] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)
  const name = speaker.display_name ?? speaker.label

  if (draft == null) {
    return (
      <span className={styles.speakerItem}>
        <span className={cx(styles.speakerName, speaker.is_me && styles.me)}>{name}</span>
        {speaker.display_name && !speaker.added && <span className={styles.originalLabel}>{speaker.label}</span>}
        <span className={styles.speakerActions}>
          {hasAudio && !speaker.added && (
            <button
              type="button"
              className={cx(styles.speakerAction, 'press')}
              disabled={play.isPending}
              onClick={() => play.mutate(speaker.label)}
              aria-label={`Play a clip of ${name}`}
              title="Play a clip"
            >
              <Icon name="play" size={15} />
            </button>
          )}
          <button
            type="button"
            className={cx(styles.speakerAction, 'press')}
            onClick={() => setDraft(name)}
            aria-label={`Rename ${name}`}
            title="Rename"
          >
            <Icon name="edit" size={15} />
          </button>
          {isRemovable(speaker) && (
            <button
              type="button"
              className={cx(styles.speakerAction, 'press')}
              onClick={() => (speaker.added ? remove.mutate(speaker.label) : setRemoving(true))}
              aria-label={`Remove ${name}`}
              title="Remove"
            >
              <Icon name="trash" size={15} />
            </button>
          )}
        </span>
        {(rename.error ?? remove.error ?? play.error) && (
          <span className={styles.error} role="alert">
            {errorText(rename.error ?? remove.error ?? play.error)}
          </span>
        )}
        {removing && <RemoveSpeakerDialog meetingId={meetingId} speaker={speaker} onClose={() => setRemoving(false)} />}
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
            // Handled here, so the drawer or popover stays open.
            e.preventDefault()
            e.stopPropagation()
            setDraft(null)
          }
        }}
      />
      <div className={styles.renameActions}>
        <Button size="sm" type="submit" variant="accent">
          Save
        </Button>
        {speaker.display_name && !speaker.added && (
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
