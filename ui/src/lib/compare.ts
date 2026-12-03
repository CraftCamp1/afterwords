import type { CompareInfo } from '../api/types'

/** The service's limits for notes from others. */
export const MAX_AUTHOR_CHARS = 100
export const MAX_NOTE_CHARS = 100_000
export const MAX_OTHER_NOTES = 20

/** The service keeps "Me" for the owner's notes, so an added note must name someone else. */
export const isOwnName = (author: string) => /^(me|you|myself)$/i.test(author.trim())

/** The element id of an added note on the meeting page, for search hits that point at it. */
export const otherNoteId = (noteId: number) => `other-note-${noteId}`

/** The service's reasons name the meeting by id, as the command line does; here it is "the meeting". */
export function reasonText(reason: string): string {
  const text = reason
    .trim()
    .replace(/^meeting \d+:\s*/i, '')
    .replace(/^meeting \d+\s+/i, 'The meeting ')
  const first = text.charAt(0).toUpperCase() + text.slice(1)
  return /[.!?]$/.test(first) ? first : `${first}.`
}

/** The service's fixed reason when the draft was edited after a run started; retrying cannot help then. */
export const EDITED_SINCE_STARTED = 'The combined notes were edited after this run was started. Start a new comparison.'

export const editedSinceStarted = (error: string) => error.trim() === EDITED_SINCE_STARTED

/** What leaves the PC, in words: only the parts the run would really send. */
export function cloudText(info: Pick<CompareInfo, 'own_note' | 'other_notes' | 'has_transcript' | 'destination'>): string {
  const parts = [
    info.own_note ? 'your notes' : null,
    info.other_notes > 0 ? 'the added notes' : null,
    info.has_transcript ? 'the transcript' : null,
  ].filter((p) => p != null)
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}` : (parts[0] ?? 'the notes')
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} are sent to ${info.destination ?? 'the cloud'} to write the comparison.`
}
