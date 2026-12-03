import type { EngineName, Job, Meeting, RecordingStatus } from '../api/types'
import { formatPercent } from './format'

const STEP_LABELS: Record<string, string> = {
  transcribe: 'Transcribing',
  label: 'Labelling speakers',
  merge: 'Merging tracks',
  summarize: 'Writing summary',
  cleanup: 'Cleaning up',
  compare: 'Comparing notes',
}

export function stepLabel(step: string): string {
  return STEP_LABELS[step] ?? step
}

/** Progress over the whole pipeline, 0 to 1. A redo only runs the summary step, so its own progress is used. */
export function overallProgress(job: Job): number {
  if (job.kind === 'redo' || job.step_index == null || job.step_count <= 0) return clamp(job.progress)
  return clamp((job.step_index + clamp(job.progress)) / job.step_count)
}

const clamp = (n: number) => Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0))

export type MeetingState =
  | { kind: 'recording' }
  | { kind: 'queued'; redo: boolean; labels: boolean }
  | { kind: 'processing'; redo: boolean; labels: boolean; step: string; detail: string; percent: string; progress: number }
  | { kind: 'failed'; redo: boolean; labels: boolean; summary: boolean; step: string; error: string; engine: EngineName }
  /** Notes being compared: the recording, transcript and summary are done and usable. */
  | { kind: 'comparing'; queued: boolean }
  | { kind: 'done' }

/**
 * What to show for a meeting. `live` is the job from the polled state snapshot, which carries
 * progress between list refetches.
 */
export function meetingState(meeting: Meeting, live?: Job): MeetingState {
  if (meeting.status === 'recording') return { kind: 'recording' }
  const job = live ?? meeting.job
  // The service marks the meeting queued and processing while it compares; that says nothing about
  // the recording, and a failed comparison shows only in the compare area.
  if (job?.kind === 'compare') {
    if (job.state === 'running' || job.state === 'queued') return { kind: 'comparing', queued: job.state === 'queued' }
    return { kind: 'done' }
  }
  const redo = job?.kind === 'redo'
  // Speaker labels added to a processed meeting: its transcript and summary stay usable meanwhile.
  const labels = job?.kind === 'label'
  if (job?.state === 'running') {
    const detail =
      redo || job.step_index == null
        ? formatPercent(job.progress)
        : `Step ${job.step_index + 1} of ${job.step_count}, ${formatPercent(job.progress)}`
    return {
      kind: 'processing',
      redo,
      labels,
      step: stepLabel(job.step),
      detail,
      percent: formatPercent(job.progress),
      progress: overallProgress(job),
    }
  }
  if (job?.state === 'queued') return { kind: 'queued', redo, labels }
  if (meeting.status === 'failed' || job?.state === 'failed') {
    return {
      kind: 'failed',
      redo,
      labels,
      // Only the summary is missing: the transcript and notes are usable.
      summary: redo || job?.step === 'summarize',
      step: job ? stepLabel(job.step) : '',
      error: job?.error?.trim() ? job.error.trim() : 'No reason was given.',
      // The engine a retry would use: the job's own, or the meeting's.
      engine: job?.engine ?? meeting.engine,
    }
  }
  if (meeting.status === 'queued') return { kind: 'queued', redo: false, labels: false }
  if (meeting.status === 'processing') {
    return { kind: 'processing', redo: false, labels: false, step: 'Processing', detail: '', percent: '', progress: 0 }
  }
  return { kind: 'done' }
}

export type CompareRun =
  | { kind: 'idle' }
  | { kind: 'queued' }
  | { kind: 'running'; progress: number; percent: string }
  | { kind: 'failed'; error: string }

/** The meeting's comparison job, when its latest job is one. */
export function compareRun(meeting: Meeting, live?: Job): CompareRun {
  const job = live ?? meeting.job
  if (job?.kind !== 'compare') return { kind: 'idle' }
  switch (job.state) {
    case 'queued':
      return { kind: 'queued' }
    case 'running':
      return { kind: 'running', progress: clamp(job.progress), percent: formatPercent(job.progress) }
    case 'failed':
      return { kind: 'failed', error: job.error?.trim() ? job.error.trim() : 'No reason was given.' }
    case 'done':
      return { kind: 'idle' }
  }
}

export function liveJobsByMeeting(jobs: readonly Job[] | undefined): Map<number, Job> {
  const map = new Map<number, Job>()
  for (const job of jobs ?? []) {
    // Running first in the snapshot, so the first one per meeting wins.
    if (!map.has(job.meeting_id)) map.set(job.meeting_id, job)
  }
  return map
}

/** How long the last state answer is trusted. */
export const STALE_AFTER_MS = 4000

/**
 * - connecting: no answer yet, and it is still early
 * - unknown: no answer at all, and the service is failing or slow
 * - stale: there was an answer, but the last poll failed or it is too old
 */
export type LiveLink = 'connecting' | 'fresh' | 'stale' | 'unknown'

export function liveLink(input: { heardAt: number | null; failing: boolean; startedAt: number; now: number }): LiveLink {
  const { heardAt, failing, startedAt, now } = input
  if (heardAt == null) return failing || now - startedAt >= STALE_AFTER_MS ? 'unknown' : 'connecting'
  return failing || now - heardAt > STALE_AFTER_MS ? 'stale' : 'fresh'
}

/** Which tracks a running recording takes in; `missing` when one of them is silent. */
export function recordedTracks(status: Pick<RecordingStatus, 'mic_active' | 'system_active'>): {
  text: string
  missing: boolean
} {
  const { mic_active: mic, system_active: system } = status
  if (mic && system) return { text: 'Microphone and computer audio', missing: false }
  if (mic) return { text: 'Microphone only: computer audio is not being recorded', missing: true }
  if (system) return { text: 'Computer audio only: the microphone is not being recorded', missing: true }
  return { text: 'Nothing is being recorded: no microphone or computer audio', missing: true }
}
