import type { Job } from '../api/types'

/** Where a transcription was when it was first and last seen to move. */
export interface Pace {
  jobId: number
  from: { at: number; progress: number }
  to: { at: number; progress: number }
}

// Less than this says little: the first stretches of speech differ much in length.
const ENOUGH_MS = 15_000
const ENOUGH_PROGRESS = 0.04

/** The pace with this look at the job added; null while it is not transcribing or nothing is counted. */
export function nextPace(pace: Pace | null, job: Job | undefined, now: number): Pace | null {
  if (job?.state !== 'running' || job.step !== 'transcribe' || job.activity || job.progress <= 0) return null
  const here = { at: now, progress: job.progress }
  // Progress that went back is a new start.
  if (pace?.jobId !== job.id || job.progress < pace.to.progress) return { jobId: job.id, from: here, to: here }
  return job.progress > pace.to.progress ? { ...pace, to: here } : pace
}

/** "about 12 min left" for the transcription at its pace so far; null until that can be told. */
export function timeLeftText(pace: Pace | null, now: number): string | null {
  if (!pace) return null
  const took = pace.to.at - pace.from.at
  const moved = pace.to.progress - pace.from.progress
  if (took < ENOUGH_MS || moved < ENOUGH_PROGRESS) return null
  const left = ((1 - pace.to.progress) * took) / moved - (now - pace.to.at)
  const minutes = Math.ceil(left / 60_000)
  if (minutes <= 1) return 'about a minute left'
  if (minutes < 60) return `about ${String(minutes)} min left`
  return `about ${String(Math.floor(minutes / 60))} h ${String(minutes % 60).padStart(2, '0')} min left`
}
