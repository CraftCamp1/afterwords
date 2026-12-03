import { useEffect, useRef, useState } from 'react'
import { ApiError, errorText } from '../../api/errors'
import { useEngines, useMeeting, useRedoSummary, useRetryMeeting, useSetup, useUpdateMeeting } from '../../api/queries'
import type { EngineName, Job, MeetingDetail, RecordingStatus } from '../../api/types'
import { Button } from '../../components/Button'
import { ErrorState, Loading } from '../../components/States'
import { ProgressBar } from '../../components/ProgressBar'
import { cloudNotice, findEngine, movedDestination, retryLabel, WHERE_UNCHECKED, whereUnchecked } from '../../lib/engines'
import { openChoices, otherNoteId } from '../../lib/compare'
import { formatLength } from '../../lib/format'
import type { HitFocus, Phrase } from '../../lib/search'
import { speechModelBytes } from '../../lib/speechModel'
import { meetingState, recordedTracks, workingText, type MeetingState } from '../../lib/status'
import { ActionItemsBlock } from '../actionItems/ActionItemsBlock'
import { SidebarButton } from '../sidebar/Sidebar'
import { EngineMenu } from './EngineMenu'
import { CompareResult } from './CompareResult'
import { CodeSection } from './CodeSection'
import { AskView } from './AskView'
import { ComparisonView } from './ComparisonView'
import { MeetingTopBar, type Flash } from './MeetingTopBar'
import { NotesSection } from './NotesSection'
import { OtherNotesSection } from './OtherNotesSection'
import { useNoteDrafts } from './noteDraftsContext'
import styles from './MeetingPane.module.css'
import { StartTimeEditor } from './StartTimeEditor'
import { SummarySection } from './SummarySection'
import { TitleEditor } from './TitleEditor'
import { ASK_TOGGLE_ID, COMPARISON_TOGGLE_ID } from './transcriptToggle'
import { useShownComparison } from './useShownComparison'

type View = 'comparison' | 'ask'

const LANGUAGES: Record<string, string> = { en: 'English', no: 'Norwegian', nb: 'Norwegian', nn: 'Norwegian' }

interface Props {
  meetingId: number | null
  /** Set when a search hit opened the meeting, or the comparison or ask view is open: the part to show, and the transcript line to mark. */
  focus: HitFocus | null
  /** The search's words, to mark in the notes' neighbours; empty when not searching. */
  searchPhrases: readonly Phrase[]
  liveJob: Job | undefined
  /** All queued and running jobs, questions included, from the polled state. */
  queue: readonly Job[] | undefined
  recording: RecordingStatus | undefined
  /** No meetings at all yet. */
  firstRun: boolean
  /** The list shows search results, which say for themselves what was found. */
  searching: boolean
  /** A short message for the empty page, such as why the meeting closed. */
  notice: string | null
  /** Leaves the meeting, with the message to show. */
  onGone: (message: string) => void
  onDelete: (meetingId: number, title: string) => void
  drawerOpen: boolean
  onToggleDrawer: () => void
  /** Opens the transcript drawer at a line, from the comparison or ask view. */
  onOpenLine: (view: View, segmentId: number) => void
  /** Switches between the notes page (null) and the comparison or ask view. */
  onShowView: (view: View | null) => void
}

export function MeetingPane(props: Props) {
  const { meetingId, firstRun, searching, notice, onGone } = props
  const detail = useMeeting(meetingId)
  const drafts = useNoteDrafts()
  const gone = detail.error instanceof ApiError && detail.error.status === 404

  useEffect(() => {
    if (!gone || meetingId == null) return
    drafts.discard(meetingId)
    onGone('That meeting is no longer there. It was deleted, maybe from another window.')
  }, [gone, meetingId, drafts, onGone])

  if (meetingId == null) {
    return (
      <>
        <header className={styles.bar}>
          <SidebarButton />
        </header>
        <div className={styles.scroll}>
          <div className={styles.reading}>
            {notice ? (
              <Notice text={notice} />
            ) : searching ? null : (
              <p className={styles.emptyLine}>
                {firstRun ? 'Your meetings will appear here. Start one with New recording.' : 'Pick a meeting from the list.'}
              </p>
            )}
          </div>
        </div>
      </>
    )
  }

  if (!detail.data) {
    return (
      <>
        <header className={styles.bar}>
          <SidebarButton />
        </header>
        <div className={styles.scroll}>
          <div className={styles.reading}>
            {detail.isPending && <Loading label="Loading the meeting" />}
            {detail.isError && !gone && (
              <ErrorState title="This meeting could not be loaded" error={detail.error} onRetry={() => void detail.refetch()} />
            )}
          </div>
        </div>
      </>
    )
  }

  return (
    <MeetingView
      // Opening another hit starts the view again at that hit; a transcript line opens in the drawer,
      // so the page stays where it is, and the comparison view keeps the version picked on the notes page.
      key={props.focus && !['transcript', 'comparison', 'ask'].includes(props.focus.tab) ? `${meetingId}:${props.focus.tab}:${props.focus.line ?? ''}` : meetingId}
      detail={detail.data}
      {...props}
    />
  )
}

/** Gets focus, so after the meeting closes the keyboard is not left on a button that is gone. */
function Notice({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <p ref={ref} className={styles.emptyLine} tabIndex={-1} role="status">
      {text}
    </p>
  )
}

function MeetingView({
  detail,
  focus,
  searchPhrases,
  liveJob,
  queue,
  recording,
  onDelete,
  drawerOpen,
  onToggleDrawer,
  onOpenLine,
  onShowView,
}: Props & { detail: MeetingDetail }) {
  const { meeting } = detail
  const state = meetingState(meeting, liveJob, speechModelBytes(useSetup().data))
  const liveRecording = recording?.active && recording.meeting_id === meeting.id ? recording : undefined
  const rename = useUpdateMeeting(meeting.id)
  const update = useUpdateMeeting(meeting.id)
  const [actionError, setActionError] = useState<string | null>(null)
  const [flash, setFlash] = useState<Flash | null>(null)
  const notesRef = useRef<HTMLElement>(null)
  const summaryRef = useRef<HTMLElement>(null)
  const othersRef = useRef<HTMLElement>(null)
  const combinedRef = useRef<HTMLElement>(null)
  const pageRef = useRef<HTMLElement>(null)
  const comparisonHeading = useRef<HTMLHeadingElement>(null)
  const version = useShownComparison(meeting.id, detail.comparison ?? null)
  const comparisonOpen = focus?.tab === 'comparison' && detail.comparison != null && state.kind !== 'recording'
  const askOpen = focus?.tab === 'ask' && state.kind !== 'recording'
  const view: View | null = comparisonOpen ? 'comparison' : askOpen ? 'ask' : null
  // The meeting cannot be deleted while a question about it is being answered.
  const answering = queue?.some((j) => j.meeting_id === meeting.id && j.kind === 'ask' && j.state === 'running') ?? false
  const language = meeting.language ? (LANGUAGES[meeting.language] ?? meeting.language) : null
  const busy = state.kind === 'recording' || state.kind === 'processing' || state.kind === 'queued'

  const focusTab = focus?.tab
  const focusLine = focus?.line ?? null
  useEffect(() => {
    const note = focusTab === 'others' && focusLine != null ? document.getElementById(otherNoteId(focusLine)) : null
    const parts = { notes: notesRef, summary: summaryRef, others: othersRef, combined: combinedRef }
    const target = note ?? (focusTab && focusTab !== 'transcript' && focusTab !== 'comparison' && focusTab !== 'ask' ? parts[focusTab].current : null)
    const page = pageRef.current
    // Only the page scrolls: scrollIntoView would also shift the hidden overflow of the frame around
    // it when the part sits near the end.
    if (!target || !page) return
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0
    page.scrollTop += target.getBoundingClientRect().top - page.getBoundingClientRect().top - margin
  }, [focusTab, focusLine])

  // Each view starts at its top, but the ask view at its newest exchange; focus goes to the view that
  // opened (the ask view takes it into its field once loaded), or back to its toggle (not when a
  // transcript hit closed it from the sidebar).
  const wasView = useRef(view)
  useEffect(() => {
    const before = wasView.current
    if (before === view) return
    wasView.current = view
    if (view !== 'ask' && pageRef.current) pageRef.current.scrollTop = 0
    if (view === 'comparison') comparisonHeading.current?.focus()
    else if (view === 'ask') return
    else if (focusTab == null) document.getElementById(before === 'ask' ? ASK_TOGGLE_ID : COMPARISON_TOGGLE_ID)?.focus()
  }, [view, focusTab])

  return (
    <>
      <MeetingTopBar
        detail={detail}
        state={state}
        drawerOpen={drawerOpen}
        onToggleDrawer={onToggleDrawer}
        comparison={detail.comparison ? { open: comparisonOpen, toChoose: openChoices((version.shown ?? detail.comparison).disagreements).open } : null}
        onToggleComparison={() => onShowView(comparisonOpen ? null : 'comparison')}
        askOpen={state.kind === 'recording' ? null : askOpen}
        onToggleAsk={() => onShowView(askOpen ? null : 'ask')}
        answering={answering}
        onDelete={() => onDelete(meeting.id, meeting.title)}
        onError={setActionError}
        flash={flash}
        onFlash={setFlash}
      />
      <article ref={pageRef} className={styles.scroll} aria-labelledby="meeting-title">
        <div className={styles.reading}>
          <TitleEditor title={meeting.title} onSave={(title) => rename.mutateAsync({ title })} />
          <div className={styles.meta}>
            <StartTimeEditor startedAt={meeting.started_at} onSave={(started_at) => update.mutateAsync({ started_at })} />
            <StatusMeta state={state} paused={liveRecording?.state === 'paused'} />
            {liveRecording?.state === 'recording' && <Tracks status={liveRecording} />}
            {!meeting.recorded ? (
              <span>No recording</span>
            ) : (
              !busy && (
                <>
                  {meeting.duration_ms != null && <span className="num">{formatLength(meeting.duration_ms)}</span>}
                  {language && <span>{language}</span>}
                </>
              )
            )}
            {meeting.has_audio && state.kind === 'done' && (
              <span title="Deleted automatically after the retention time in Settings">Audio kept on this PC</span>
            )}
            {meeting.archived && <span>Archived</span>}
            {meeting.keep && <span title="Never archived or deleted by the rules for old meetings">Kept</span>}
          </div>
          {state.kind === 'processing' && (
            <div className={styles.progress}>
              <ProgressBar value={state.progress} label="Processing progress" working={!state.measured} />
            </div>
          )}
          {state.kind === 'failed' && <FailureLine detail={detail} state={state} />}
          {(actionError ?? update.error) && (
            <p className={styles.problem} role="alert">
              {actionError ?? `Not saved: ${errorText(update.error)}`}
            </p>
          )}

          {askOpen ? (
            <AskView detail={detail} queueBusy={queue?.some((j) => j.state === 'running') ?? false} pageRef={pageRef} onOpenLine={(line) => onOpenLine('ask', line)} />
          ) : comparisonOpen ? (
            <ComparisonView
              detail={detail}
              liveJob={liveJob}
              version={version}
              onOpenLine={(line) => onOpenLine('comparison', line)}
              headingRef={comparisonHeading}
            />
          ) : (
            <>
              <NotesSection
                ref={notesRef}
                meetingId={meeting.id}
                saved={detail.note}
                recording={state.kind === 'recording'}
              />
              {state.kind !== 'recording' && (
                <>
                  <OtherNotesSection ref={othersRef} detail={detail} liveJob={liveJob} />
                  {detail.comparison && (
                    <CompareResult
                      ref={combinedRef}
                      detail={{ ...detail, comparison: detail.comparison }}
                      liveJob={liveJob}
                      version={version}
                      onOpenComparison={() => onShowView('comparison')}
                      paused={state.kind === 'comparing'}
                    />
                  )}
                  {meeting.recorded && (
                    <SummarySection ref={summaryRef} detail={detail} state={state} searchPhrases={searchPhrases} />
                  )}
                  <ActionItemsBlock meetingId={meeting.id} hasSummary={detail.summary != null} />
                  {meeting.recorded && detail.summary && (
                    <CodeSection
                      meetingId={meeting.id}
                      queueBusy={queue?.some((j) => j.state === 'running') ?? false}
                      onFlash={setFlash}
                      onError={setActionError}
                    />
                  )}
                </>
              )}
            </>
          )}
        </div>
      </article>
    </>
  )
}

function StatusMeta({ state, paused }: { state: MeetingState; paused: boolean }) {
  switch (state.kind) {
    case 'recording':
      return <span>{paused ? 'Recording paused' : 'Recording now'}</span>
    case 'queued':
      return (
        <span>
          {state.redo
            ? 'Summary redo queued, starts after the current meeting'
            : state.labels
              ? 'Speaker labels queued, starts after the current meeting'
              : 'Queued, starts after the current meeting'}
        </span>
      )
    case 'processing': {
      const what = state.redo ? 'Redoing the summary' : state.labels ? `Adding speaker labels: ${state.step.toLowerCase()}` : state.step
      const detail = state.detail ? state.detail.charAt(0).toLowerCase() + state.detail.slice(1) : ''
      return <span className="num">{workingText(what, detail, state.measured)}</span>
    }
    default:
      return null
  }
}

/** A silent track is a real failure, so it is said in plain text, not muted. */
function Tracks({ status }: { status: RecordingStatus }) {
  const { text, missing } = recordedTracks(status)
  if (!missing) return <span>{text}</span>
  return (
    <span className={styles.trackMissing}>
      <span className={styles.warmDot} aria-hidden="true" />
      {text}
    </span>
  )
}

/** One line under the title: what failed, why, and a retry. The transcript and notes stay usable. */
function FailureLine({ detail, state }: { detail: MeetingDetail; state: Extract<MeetingState, { kind: 'failed' }> }) {
  const reason = state.error.replace(/\.$/, '')
  const what = state.summary
    ? 'The summary could not be written'
    : state.labels
      ? 'Speaker labels could not be added'
      : `Processing stopped${state.step ? ` at ${state.step.toLowerCase()}` : ''}`
  return (
    <section className={styles.failure} aria-label="Status">
      <p>
        {what}: {reason}.
      </p>
      {state.redo ? (
        <RedoAgain detail={detail} failedEngine={state.engine} />
      ) : (
        <Retry meetingId={detail.meeting.id} engine={state.engine} failedDestination={detail.meeting.job?.destination} />
      )}
    </section>
  )
}

/** A retry sends to where the engine points now, so a moved address is named on the button. */
function Retry({ meetingId, engine, failedDestination }: { meetingId: number; engine: EngineName; failedDestination: string | null | undefined }) {
  const retry = useRetryMeeting(meetingId)
  const engines = useEngines()
  const status = findEngine(engines.data, engine)
  const moved = movedDestination(failedDestination, status)
  const notice = status ? cloudNotice(status) : whereUnchecked(engines) ? WHERE_UNCHECKED : null
  return (
    <>
      <div className={styles.failureActions}>
        <Button size="sm" variant="accent" onClick={() => retry.mutate()} disabled={retry.isPending}>
          {retry.isPending ? 'Retrying…' : moved ? retryLabel(moved) : 'Retry'}
        </Button>
        {notice && <span className={styles.failureNote}>{notice}</span>}
      </div>
      {retry.error && <p className={styles.problem}>{errorText(retry.error)}</p>}
    </>
  )
}

/** A failed redo is not retried as it was: the engine may be the reason, so it can be changed. */
function RedoAgain({ detail, failedEngine }: { detail: MeetingDetail; failedEngine: EngineName }) {
  const redo = useRedoSummary(detail.meeting.id)
  const [picked, setPicked] = useState<EngineName | null>(null)
  const engine = picked ?? failedEngine
  const engines = useEngines()
  const status = findEngine(engines.data, engine)
  const notice = status ? cloudNotice(status) : whereUnchecked(engines) ? WHERE_UNCHECKED : null
  return (
    <>
      <div className={styles.failureActions}>
        <Button size="sm" variant="accent" onClick={() => redo.mutate(engine)} disabled={redo.isPending}>
          {redo.isPending ? 'Queuing…' : 'Try again'}
        </Button>
        <EngineMenu value={engine} onChange={setPicked} label="Engine for the new try" />
        {notice && <span className={styles.failureNote}>{notice}</span>}
      </div>
      {redo.error && <p className={styles.problem}>{errorText(redo.error)}</p>}
    </>
  )
}
