import type { BackupStatus } from '../api/types'
import { formatDateTime } from './format'

/** 0 bytes, 980 KB, 12.4 MB, 3.1 GB: the units Windows Explorer uses, counted in 1024s. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} bytes`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return unit === 0 ? `${Math.round(value)} KB` : `${value.toFixed(1)} ${units[unit]}`
}

const files = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'file' : 'files'}`

export function progressText(running: NonNullable<BackupStatus['running']>): string {
  if (running.phase === 'database') return 'Copying the database…'
  if (running.phase === 'finishing') return 'Finishing…'
  return `${formatSize(running.bytes_done)} of ${formatSize(running.bytes_total)}`
}

export function lastBackupText(last: NonNullable<BackupStatus['last']>, locale?: string): string {
  return `${formatDateTime(new Date(last.created_at), locale)}, ${formatSize(last.bytes)} in ${files(last.files)}.`
}

export function skippedText(last: NonNullable<BackupStatus['last']>): string | null {
  const n = last.skipped_recording
  if (n === 0) return null
  return n === 1
    ? 'The audio of the meeting being recorded was left out.'
    : `The audio of ${n} meetings being recorded was left out.`
}

/** What to say when a run has ended: a finished run clears the last failure, so a failure shown is the latest run. */
export function endText(after: BackupStatus): string {
  if (after.last_failure) return `The backup failed. ${after.last_failure.error}`
  return after.last ? `Backup finished: ${formatSize(after.last.bytes)}.` : 'The backup ended.'
}
