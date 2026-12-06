import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'

export type ServiceStatus =
  | { state: 'starting' }
  | { state: 'running' }
  | { state: 'failed'; message: string; logDir: string }

export const getServiceStatus = () => invoke<ServiceStatus>('service_status')

export const restartService = () => invoke<undefined>('restart_service')

export const WIDGET_WINDOW = 'widget'

/** From the recording widget: brings the main window forward. */
export const openMainWindow = () => invoke<undefined>('open_main').catch(() => undefined)

/** Only the desktop window has Windows' folder dialog; a browser tab keeps the typed path. */
export const canPickFolder = isTauri

/** The folder chosen in Windows' folder dialog, opened at `start` when that exists; null when cancelled. */
export const pickFolder = (start: string | null) => invoke<string | null>('pick_folder', { start })

/** As for folders: only the desktop window has Windows' file dialog. */
export const canPickFile = isTauri

/** The audio file chosen in Windows' file dialog; null when cancelled. */
export const pickAudioFile = () => invoke<string | null>('pick_audio_file')

/** Files dragged over or dropped on the desktop window; `paths` is empty except on a drop. */
export function onFileDrag(handler: (state: 'over' | 'left' | 'dropped', paths: string[]) => void): Promise<UnlistenFn> {
  const stops = [
    listen('tauri://drag-enter', () => handler('over', [])),
    listen('tauri://drag-leave', () => handler('left', [])),
    listen<{ paths: string[] }>('tauri://drag-drop', (event) => handler('dropped', event.payload.paths)),
  ]
  return Promise.all(stops).then((all) => () => all.forEach((stop) => stop()))
}

export function onServiceStatus(handler: (status: ServiceStatus) => void): Promise<UnlistenFn> {
  return listen<ServiceStatus>('service-status', (event) => handler(event.payload))
}

/** While quitting takes time the shell shows a message; null clears it. */
export function onShellBusy(handler: (message: string | null) => void): Promise<UnlistenFn> {
  return listen<string | null>('shell-busy', (event) => handler(event.payload))
}

/** Before quitting, the shell asks the page to save typed notes and waits for the answer to that request. */
export function answerFlushRequests(): Promise<UnlistenFn> {
  return listen<number>('flush-notes', (event) => {
    const id = event.payload
    const flush = window.meetingNotes?.flushNotes() ?? Promise.resolve(true)
    void flush
      .catch(() => false)
      .then((ok) => invoke('notes_flushed', { id, ok }))
      // The shell then asks the user, as for a page that did not answer.
      .catch(() => undefined)
  })
}
