/**
 * Autosave for the notes editor. Every edit gets a version number; a save carries the version it
 * sent, so an answer for an older version never marks newer text as saved.
 */
export interface AutosaveState {
  version: number
  savedVersion: number
  /** Version of the save in flight, if any. */
  saving: number | null
  failed: boolean
}

export type AutosaveEvent =
  | { type: 'edit' }
  | { type: 'saveStarted'; version: number }
  | { type: 'saveSucceeded'; version: number }
  | { type: 'saveFailed'; version: number }
  | { type: 'reset' }

export const INITIAL_AUTOSAVE: AutosaveState = { version: 0, savedVersion: 0, saving: null, failed: false }

export function autosaveReducer(state: AutosaveState, event: AutosaveEvent): AutosaveState {
  switch (event.type) {
    case 'edit':
      return { ...state, version: state.version + 1 }
    case 'saveStarted':
      return { ...state, saving: event.version, failed: false }
    case 'saveSucceeded':
      return {
        ...state,
        saving: state.saving === event.version ? null : state.saving,
        savedVersion: Math.max(state.savedVersion, event.version),
        failed: false,
      }
    case 'saveFailed':
      if (event.version < state.savedVersion) return state
      return { ...state, saving: state.saving === event.version ? null : state.saving, failed: true }
    case 'reset':
      return INITIAL_AUTOSAVE
  }
}

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'failed'

export function saveStatus(state: AutosaveState): SaveStatus {
  if (state.saving != null) return 'saving'
  if (state.savedVersion >= state.version) return 'saved'
  return state.failed ? 'failed' : 'unsaved'
}

/** Start a save now? Not while one is in flight: the next one starts when it settles. */
export function shouldSave(state: AutosaveState): boolean {
  return state.saving == null && state.savedVersion < state.version
}

export const SAVE_STATUS_TEXT: Record<SaveStatus, string> = {
  saved: 'Saved',
  unsaved: 'Not saved yet',
  saving: 'Saving…',
  failed: 'Not saved',
}
