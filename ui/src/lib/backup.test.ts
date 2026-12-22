import type { BackupStatus } from '../api/types'
import { endText, formatSize, progressText, reminderText, scheduleText, skippedText } from './backup'

const status = (patch: Partial<BackupStatus> = {}): BackupStatus => ({
  folder: 'D:\\Backups',
  folder_problem: null,
  running: null,
  last: null,
  last_failure: null,
  automatic_folder: 'C:\\data\\backups',
  automatic_count: 0,
  automatic_keep: 5,
  retention_count: 0,
  retention_keep: 3,
  every_days: 7,
  next_due_at: null,
  scheduled_keep: 4,
  remind: false,
  daily_count: 0,
  daily_keep: 5,
  damaged: false,
  ...patch,
})

const last = {
  created_at: '2026-12-01T10:00:00Z',
  folder: 'D:\\Backups\\AfterWords backup 2026-12-01 11.00.00',
  bytes: 3 * 1024 ** 3,
  files: 12,
  skipped_recording: 0,
}

describe('formatSize', () => {
  it('counts in 1024s like Windows Explorer', () => {
    expect(formatSize(0)).toBe('0 bytes')
    expect(formatSize(1023)).toBe('1023 bytes')
    expect(formatSize(1024 * 980)).toBe('980 KB')
    expect(formatSize(1024 ** 2 * 12.4)).toBe('12.4 MB')
    expect(formatSize(1024 ** 3 * 3.1)).toBe('3.1 GB')
  })
})

describe('progressText', () => {
  const running = {
    started_at: '2026-12-01T10:00:00Z',
    bytes_done: 1024 ** 3,
    bytes_total: 4 * 1024 ** 3,
    files_done: 3,
    files_total: 12,
    progress: 0.25,
  }

  it('says the step, and the bytes while files are copied', () => {
    expect(progressText({ ...running, phase: 'database' })).toBe('Copying the database…')
    expect(progressText({ ...running, phase: 'files' })).toBe('1.0 GB of 4.0 GB')
    expect(progressText({ ...running, phase: 'finishing' })).toBe('Finishing…')
  })
})

describe('skippedText', () => {
  it('says nothing when no recording was left out', () => {
    expect(skippedText(last)).toBeNull()
    expect(skippedText({ ...last, skipped_recording: 1 })).toBe('The audio of the meeting being recorded was left out.')
    expect(skippedText({ ...last, skipped_recording: 2 })).toMatch(/^The audio of 2 meetings/)
  })
})

describe('endText', () => {
  it('gives the failure when the run failed, else the size', () => {
    expect(endText(status({ last }))).toBe('Backup finished: 3.0 GB.')
    const failed = status({ last, last_failure: { at: '2026-12-02T10:00:00Z', error: 'The disk is full.' } })
    expect(endText(failed)).toBe('The backup failed. The disk is full.')
  })
})

describe('scheduleText', () => {
  const now = new Date('2026-12-20T12:00:00Z')
  it('says when the next backup comes', () => {
    const text = scheduleText(status({ next_due_at: '2026-12-24T10:00:00Z' }), now, 'en-GB')
    expect(text).toMatch(/^Next backup: 24 Dec 2026, \d\d:00\./)
    expect(text).toContain('The newest 4 scheduled backups are kept')
  })
  it('says soon when one is due now', () => {
    expect(scheduleText(status({ next_due_at: '2026-12-20T12:00:00Z' }), now)).toMatch(
      /^Next backup: soon, while AfterWords is open\./,
    )
  })
  it('asks for a folder first, and says when the schedule is off', () => {
    expect(scheduleText(status({ folder: '', next_due_at: '2026-12-20T12:00:00Z' }), now)).toBe(
      'Choose a backup folder to start the scheduled backups.',
    )
    expect(scheduleText(status({ every_days: 0 }), now)).toBe('Backups are made only when you press Back up now.')
  })
})

describe('reminderText', () => {
  const now = new Date('2026-12-20T12:00:00Z')
  it('counts the days since the last backup', () => {
    expect(reminderText(status({ last: { ...last, created_at: '2026-12-11T09:00:00Z' } }), now)).toBe(
      'Your meetings were last backed up 9 days ago.',
    )
    expect(reminderText(status(), now)).toBe('Your meetings have never been backed up.')
  })
})
