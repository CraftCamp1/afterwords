import type { RetentionRun, Settings } from '../api/types'
import { formatDateTime } from './format'
import { isLinux } from './system'

export const MIN_DAYS = 7
export const MAX_DAYS = 3650
export const DEFAULT_ARCHIVE_DAYS = 365
export const DEFAULT_DELETE_DAYS = 730

/** An older service has no retention: no archive controls are shown then. */
export function hasRetention(settings: Settings | undefined): boolean {
  return settings != null && 'archive_after_days' in settings
}

const meetings = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'meeting is' : 'meetings are'}`

export function archiveCountText(count: number, days: number): string {
  return `${meetings(count)} older than ${days} days and would be archived.`
}

export function deleteCountText(count: number, days: number): string {
  return `${meetings(count)} older than ${days} days and would be deleted.`
}

/** Turning delete on, or deleting sooner, needs a confirm step; later or off does not. */
export function needsConfirm(saved: number | null | undefined, chosen: number | null): boolean {
  return chosen != null && (saved == null || chosen < saved)
}

export function daysProblem(archive: number | null, remove: number | null): string | null {
  for (const days of [archive, remove]) {
    if (days != null && (!Number.isInteger(days) || days < MIN_DAYS || days > MAX_DAYS)) {
      return `Choose between ${MIN_DAYS} and ${MAX_DAYS} days.`
    }
  }
  if (archive != null && remove != null && remove <= archive) {
    return 'Delete must be set to more days than archive, so meetings are archived before they are deleted.'
  }
  return null
}

export function lastRunText(run: RetentionRun | null | undefined, locale?: string): string {
  if (!run) return 'Not run yet.'
  const when = formatDateTime(new Date(run.ran_at), locale)
  if (run.outcome === 'skipped_recording') return `Last run ${when}: waited, because a recording was running.`
  if (run.outcome === 'copy_failed') {
    return `Last run ${when}: nothing was changed, because the safety copy of the database could not be made${
      run.reason ? ` (${run.reason})` : ''
    }.`
  }
  if (run.outcome === 'skipped_clock') {
    return `Last run ${when}: nothing was changed, because the PC's clock looks wrong. Check the date and time in ${isLinux() ? 'the system' : 'Windows'} settings.`
  }
  if (run.outcome === 'skipped_too_many') {
    return `Last run ${when}: ${run.archived} archived, nothing deleted, because the delete rule would delete ${
      run.would_delete ?? 'most'
    } of ${run.meeting_count ?? 'all'} meetings. Check the days above. If they are right, delete them below.`
  }
  if (run.outcome === 'error') {
    return `Last run ${when}: it stopped with an error${run.reason ? ` (${run.reason})` : ''}. The next run tries again.`
  }
  return `Last run ${when}: ${run.archived} archived, ${run.deleted} deleted.`
}
