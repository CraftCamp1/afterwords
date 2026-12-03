import type { RetentionRun, Settings } from '../api/types'
import { archiveCountText, daysProblem, deleteCountText, hasRetention, lastRunText, needsConfirm } from './retention'

const run = (over: Partial<RetentionRun>): RetentionRun => ({
  ran_at: '2026-12-03T08:00:00Z',
  outcome: 'done',
  archived: 2,
  deleted: 1,
  reason: null,
  ...over,
})

describe('retention texts', () => {
  it('counts meetings in plain sentences', () => {
    expect(archiveCountText(12, 365)).toBe('12 meetings are older than 365 days and would be archived.')
    expect(deleteCountText(1, 730)).toBe('1 meeting is older than 730 days and would be deleted.')
    expect(deleteCountText(0, 730)).toBe('0 meetings are older than 730 days and would be deleted.')
  })

  it('says what the last run did', () => {
    expect(lastRunText(null)).toMatch(/^Not run yet/)
    expect(lastRunText(run({}), 'en-GB')).toMatch(/: 2 archived, 1 deleted\.$/)
    expect(lastRunText(run({ outcome: 'skipped_recording', archived: 0, deleted: 0 }))).toMatch(/a recording was running/)
    expect(lastRunText(run({ outcome: 'copy_failed', reason: 'the disk is full' }))).toMatch(
      /nothing was changed, because the safety copy of the database could not be made \(the disk is full\)\.$/,
    )
    expect(lastRunText(run({ outcome: 'skipped_clock', archived: 0, deleted: 0 }))).toMatch(/clock looks wrong/)
    expect(lastRunText(run({ outcome: 'skipped_too_many', archived: 3, deleted: 0, would_delete: 40, meeting_count: 50 }))).toMatch(
      /: 3 archived, nothing deleted, because the delete rule would delete 40 of 50 meetings\./,
    )
    expect(lastRunText(run({ outcome: 'error', reason: 'OperationalError' }))).toMatch(/an error \(OperationalError\)\. The next run/)
  })
})

describe('retention rules', () => {
  it('asks to confirm turning delete on or deleting sooner, not later or off', () => {
    expect(needsConfirm(null, 365)).toBe(true)
    expect(needsConfirm(730, 365)).toBe(true)
    expect(needsConfirm(365, 730)).toBe(false)
    expect(needsConfirm(365, 365)).toBe(false)
    expect(needsConfirm(365, null)).toBe(false)
  })

  it('refuses days out of range and delete not after archive', () => {
    expect(daysProblem(null, null)).toBeNull()
    expect(daysProblem(7, 3650)).toBeNull()
    expect(daysProblem(6, null)).toMatch(/between 7 and 3650/)
    expect(daysProblem(null, 3651)).toMatch(/between 7 and 3650/)
    expect(daysProblem(90, 90)).toMatch(/more days than archive/)
  })

  it('finds retention only on a service that sends its settings', () => {
    expect(hasRetention(undefined)).toBe(false)
    expect(hasRetention({ archive_after_days: null } as Settings)).toBe(true)
    expect(hasRetention({} as Settings)).toBe(false)
  })
})
