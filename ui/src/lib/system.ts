import { isTauri } from '@tauri-apps/api/core'

/** The system the desktop app runs on. A browser tab, as in development and the docs, reads as Windows. */
export const isLinux = () => isTauri() && navigator.userAgent.includes('Linux')

/** Where keys are kept, as it reads after "Kept in". */
export const keyStore = () => (isLinux() ? "your desktop's password store" : 'Windows Credential Manager')
