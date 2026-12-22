import type { Live } from '../../api/queries'

export type RecorderKind = 'connecting' | 'unknown' | 'idle' | 'recording' | 'paused'

/** Whether a recording runs, or ran when the service was last heard from. */
export function isRecording(live: Live): boolean {
  const recording = live.snapshot?.recording
  return recording?.active === true && recording.state !== 'stopped'
}

export function recorderKind(live: Live): RecorderKind {
  if (live.link === 'connecting') return 'connecting'
  if (live.link !== 'fresh') return 'unknown'
  if (!isRecording(live)) return 'idle'
  return live.snapshot?.recording.state === 'paused' ? 'paused' : 'recording'
}

/** The floating bar shows for a recording only; the button that starts one shows the rest of the time. */
export function barFloats(live: Live): boolean {
  return live.link !== 'connecting' && isRecording(live)
}
