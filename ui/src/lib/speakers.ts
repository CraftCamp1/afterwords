import type { MeetingDetail, SpeakersStatus } from '../api/types'

/** Said only before the first labelling: the app's one download that no install step announced. */
export function speakerDownloadNote(status: SpeakersStatus | undefined): string | null {
  // An older service sends neither field, and it only knows pyannote.
  if (status?.backend !== 'sherpa-onnx' || !(status.download_bytes > 0)) return null
  const mb = Math.max(1, Math.round(status.download_bytes / 1_000_000))
  return `The first time, about ${mb} MB of speaker models is downloaded once from GitHub. The audio stays on this PC.`
}

type Speaker = MeetingDetail['speakers'][number]

export const SHOWN_SPEAKERS = 4
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const nameOf = (s: Speaker) => s.display_name ?? s.label

/** The user first, then by name with Speaker 2 before Speaker 10. */
export const speakersInOrder = (speakers: readonly Speaker[]) =>
  [...speakers].sort((a, b) => Number(b.is_me) - Number(a.is_me) || byName.compare(nameOf(a), nameOf(b)))

/** The names in one line; a long list is cut to its start and a count. */
export function speakerLine(speakers: readonly Speaker[]): string {
  const names = speakers.map(nameOf)
  if (names.length <= SHOWN_SPEAKERS) return names.join(', ')
  const shown = names.slice(0, SHOWN_SPEAKERS - 1)
  return `${shown.join(', ')} and ${names.length - shown.length} more`
}
