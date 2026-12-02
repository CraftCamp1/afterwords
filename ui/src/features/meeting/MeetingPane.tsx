import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api/errors'
import { useMeeting } from '../../api/queries'
import type { Job, MeetingDetail, RecordingStatus } from '../../api/types'
import { EmptyState, ErrorState, Loading } from '../../components/States'
import { TabPanel, Tabs } from '../../components/Tabs'
import type { HitFocus, Phrase } from '../../lib/search'
import { meetingState } from '../../lib/status'
import { MeetingHeader } from './MeetingHeader'
import { useNoteDrafts } from './noteDraftsContext'
import styles from './MeetingPane.module.css'
import { NotesTab } from './NotesTab'
import { StatusPanel } from './StatusPanel'
import { SummaryTab } from './SummaryTab'
import { TranscriptTab } from './TranscriptTab'

interface Props {
  meetingId: number | null
  /** Set when a search hit opened the meeting: the tab to show and the transcript line to mark. */
  focus: HitFocus | null
  searchPhrases: readonly Phrase[]
  liveJob: Job | undefined
  recording: RecordingStatus | undefined
  hasMeetings: boolean
  /** A short message for the empty pane, such as why the meeting closed. */
  notice: string | null
  /** Leaves the meeting, with the message to show. */
  onGone: (message: string) => void
}

export function MeetingPane({ meetingId, focus, searchPhrases, liveJob, recording, hasMeetings, notice, onGone }: Props) {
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
      <main className={styles.pane}>
        {notice && <Notice text={notice} />}
        {hasMeetings ? (
          <EmptyState title="No meeting open">
            <p>Pick a meeting from the list. Up and Down move through it.</p>
          </EmptyState>
        ) : (
          <EmptyState title="Your meetings will show up here">
            <p>
              Press New recording when a meeting starts. Your microphone and the computer audio are recorded on this
              PC, transcribed here, and summarized with the engine you pick.
            </p>
          </EmptyState>
        )}
      </main>
    )
  }

  return (
    <main className={styles.pane}>
      {detail.isPending && <Loading label="Loading the meeting" />}
      {detail.isError && !gone && (
        <ErrorState title="This meeting could not be loaded" error={detail.error} onRetry={() => void detail.refetch()} />
      )}
      {detail.data && (
        <MeetingView
          // Opening another hit starts the view again on that hit's tab.
          key={`${meetingId}:${focus?.tab ?? ''}:${focus?.line ?? ''}`}
          detail={detail.data}
          focus={focus}
          searchPhrases={searchPhrases}
          liveJob={liveJob}
          recording={recording}
          onDeleted={() => onGone('The meeting was deleted.')}
        />
      )}
    </main>
  )
}

/** Gets focus, so after a delete the keyboard is not left on a button that is gone. */
function Notice({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <p ref={ref} className={styles.notice} tabIndex={-1} role="status">
      {text}
    </p>
  )
}

type TabKey = HitFocus['tab']

const TABS: { key: TabKey; label: string }[] = [
  { key: 'summary', label: 'Summary' },
  { key: 'transcript', label: 'Transcript' },
  { key: 'notes', label: 'My notes' },
]

function MeetingView({
  detail,
  focus,
  searchPhrases,
  liveJob,
  recording,
  onDeleted,
}: {
  detail: MeetingDetail
  focus: HitFocus | null
  searchPhrases: readonly Phrase[]
  liveJob: Job | undefined
  recording: RecordingStatus | undefined
  onDeleted: () => void
}) {
  const { meeting } = detail
  const isRecording = meeting.status === 'recording'
  const [tab, setTab] = useState<TabKey>(
    focus?.tab ?? (isRecording || (!detail.summary && detail.note) ? 'notes' : 'summary'),
  )
  const state = meetingState(meeting, liveJob)
  const liveRecording = recording?.active && recording.meeting_id === meeting.id ? recording : undefined

  return (
    <article className={styles.view} aria-labelledby="meeting-title">
      <MeetingHeader meeting={meeting} state={state} onDeleted={onDeleted} />
      <StatusPanel meeting={meeting} state={state} recording={liveRecording} />
      <div className={styles.tabs}>
        <Tabs id="meeting" label="Meeting content" tabs={TABS} value={tab} onChange={setTab} />
        <TabPanel id="meeting" tab={tab}>
          {tab === 'summary' && <SummaryTab detail={detail} state={state} />}
          {tab === 'transcript' && (
            <TranscriptTab
              meeting={meeting}
              focusLine={focus?.tab === 'transcript' ? focus.line : null}
              searchPhrases={searchPhrases}
            />
          )}
          {tab === 'notes' && <NotesTab meetingId={meeting.id} saved={detail.note} recording={isRecording} />}
        </TabPanel>
      </div>
    </article>
  )
}
