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

export const SCHEDULE_OPTIONS = [
  { value: '7', label: 'Every week' },
  { value: '1', label: 'Every day' },
  { value: '0', label: 'Off' },
] as const

/** When the next scheduled backup comes, for the hint under the schedule. */
export function scheduleText(status: BackupStatus, now = new Date(), locale?: string): string {
  if (status.every_days === 0 || !status.next_due_at) return 'Backups are made only when you press Back up now.'
  if (status.folder === '') return 'Choose a backup folder to start the scheduled backups.'
  const due = new Date(status.next_due_at)
  const when = due.getTime() <= now.getTime() ? 'soon, while AfterWords is open' : formatDateTime(due, locale)
  return `Next backup: ${when}. It does not start while a meeting records. The newest ${status.scheduled_keep} scheduled backups are kept; backups you make with Back up now are never removed.`
}

/** The reminder line: why the person should back up now. */
export function reminderText(status: BackupStatus, now = new Date()): string {
  if (!status.last) return 'Your meetings have never been backed up.'
  const days = Math.floor((now.getTime() - new Date(status.last.created_at).getTime()) / 86_400_000)
  return days >= 1
    ? `Your meetings were last backed up ${days} ${days === 1 ? 'day' : 'days'} ago.`
    : 'Your meetings have not been backed up recently.'
}
