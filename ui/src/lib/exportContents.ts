import type { FilePart } from '../api/types'

/** What an export for others holds; the transcript is never part of it. */
export type ExportContents = 'executive' | 'full' | 'combined'

export const EXPORT_CONTENTS: { value: ExportContents; label: string }[] = [
  { value: 'executive', label: 'Executive summary' },
  { value: 'full', label: 'Full summary' },
  { value: 'combined', label: 'Combined summary' },
]

const KEY = 'meetingnotes.exportContents'

export function readExportContents(): ExportContents {
  try {
    const stored = window.localStorage.getItem(KEY)
    return EXPORT_CONTENTS.find((c) => c.value === stored)?.value ?? 'full'
  } catch {
    return 'full'
  }
}

export function saveExportContents(contents: ExportContents) {
  try {
    window.localStorage.setItem(KEY, contents)
  } catch {
    // The choice then lasts until the app closes.
  }
}

/** The parts to ask for; a meeting without the chosen text sends the nearest it has. */
export function exportParts(contents: ExportContents, has: { summary: boolean; combined: boolean }): FilePart[] {
  if (contents === 'combined' && has.combined) return ['combined']
  if (has.summary) return [contents === 'executive' ? 'executive' : 'summary']
  return has.combined ? ['combined'] : ['notes', 'other_notes']
}

/** What an exported decision log holds besides the decisions and their dates. */
export type LogContents = 'decisions' | 'people'

export const LOG_CONTENTS: { value: LogContents; label: string }[] = [
  { value: 'decisions', label: 'Decisions only' },
  { value: 'people', label: 'Decisions and who decided' },
]

const LOG_KEY = 'meetingnotes.logExportContents'

export function readLogContents(): LogContents {
  try {
    const stored = window.localStorage.getItem(LOG_KEY)
    return LOG_CONTENTS.find((c) => c.value === stored)?.value ?? 'decisions'
  } catch {
    return 'decisions'
  }
}

export function saveLogContents(contents: LogContents) {
  try {
    window.localStorage.setItem(LOG_KEY, contents)
  } catch {
    // The choice then lasts until the app closes.
  }
}
