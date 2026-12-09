const KEY = 'meetingnotes.notesBeside'

export function readNotesBeside(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'true'
  } catch {
    return false
  }
}

export function saveNotesBeside(on: boolean) {
  try {
    window.localStorage.setItem(KEY, String(on))
  } catch {
    // The choice then lasts until the app closes.
  }
}
