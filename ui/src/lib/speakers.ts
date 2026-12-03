import type { SpeakersStatus } from '../api/types'

/** Said only before the first labelling: the app's one download that no install step announced. */
export function speakerDownloadNote(status: SpeakersStatus | undefined): string | null {
  // An older service sends neither field, and it only knows pyannote.
  if (status?.backend !== 'sherpa-onnx' || !(status.download_bytes > 0)) return null
  const mb = Math.max(1, Math.round(status.download_bytes / 1_000_000))
  return `The first time, about ${mb} MB of speaker models is downloaded once from GitHub. The audio stays on this PC.`
}
