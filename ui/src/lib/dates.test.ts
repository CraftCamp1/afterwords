import {
  addDays,
  dayKey,
  dayLabel,
  dayStartIso,
  findJumpTarget,
  fromLocalInputValue,
  groupByDay,
  parseDayKey,
  toLocalInputValue,
  toOffsetIso,
} from './dates'

// The test run uses Europe/Oslo (see vite.config.ts): +01:00 in winter, +02:00 in summer.

describe('day keys', () => {
  it('uses the local calendar day, not the UTC one', () => {
    // 23:30 UTC on 1 March is 00:30 on 2 March in Oslo.
    expect(dayKey(new Date('2026-03-01T23:30:00Z'))).toBe('2026-03-02')
  })

  it('rejects days that do not exist', () => {
    expect(parseDayKey('2026-02-30')).toBeNull()
    expect(parseDayKey('2026-2-3')).toBeNull()
    expect(parseDayKey('2026-02-28')?.getDate()).toBe(28)
  })

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('offsets for the API', () => {
  it('writes local time with the offset of that moment', () => {
    expect(toOffsetIso(new Date(2026, 0, 15, 9, 5, 7))).toBe('2026-01-15T09:05:07+01:00')
    expect(toOffsetIso(new Date(2026, 6, 15, 9, 5, 7))).toBe('2026-07-15T09:05:07+02:00')
  })

  it('gives each day start its own offset around the daylight saving change', () => {
    // Summer time ends at 03:00 on 25 October 2026.
    expect(dayStartIso('2026-10-25')).toBe('2026-10-25T00:00:00+02:00')
    expect(dayStartIso('2026-10-26')).toBe('2026-10-26T00:00:00+01:00')
    // It starts at 02:00 on 29 March 2026.
    expect(dayStartIso('2026-03-29')).toBe('2026-03-29T00:00:00+01:00')
    expect(dayStartIso('2026-03-30')).toBe('2026-03-30T00:00:00+02:00')
  })

  it('round-trips the datetime-local input value', () => {
    const date = new Date(2026, 9, 25, 14, 30)
    expect(toLocalInputValue(date)).toBe('2026-10-25T14:30')
    expect(fromLocalInputValue('2026-10-25T14:30')?.getTime()).toBe(date.getTime())
    expect(fromLocalInputValue('not a date')).toBeNull()
  })

  it('an edited start time keeps its meaning in UTC', () => {
    const edited = fromLocalInputValue('2026-03-02T10:00')
    expect(edited && new Date(toOffsetIso(edited)).toISOString()).toBe('2026-03-02T09:00:00.000Z')
  })
})

describe('groupByDay', () => {
  const at = (iso: string) => ({ started_at: iso })

  it('groups newest-first meetings by local day and keeps their order', () => {
    const meetings = [
      at('2026-03-02T15:00:00Z'),
      at('2026-03-02T08:00:00Z'),
      at('2026-03-01T23:30:00Z'), // 00:30 on 2 March in Oslo
      at('2026-03-01T10:00:00Z'),
    ]
    const groups = groupByDay(meetings, (m) => new Date(m.started_at))
    expect(groups.map((g) => [g.key, g.items.length])).toEqual([
      ['2026-03-02', 3],
      ['2026-03-01', 1],
    ])
    expect(groups[0]?.items[2]).toBe(meetings[2])
  })

  it('returns no groups for no meetings', () => {
    expect(groupByDay([], () => new Date())).toEqual([])
  })
})

describe('dayLabel', () => {
  const now = new Date(2026, 2, 4, 12, 0)

  it('names today and yesterday', () => {
    expect(dayLabel('2026-03-04', now, 'en-GB')).toBe('Today')
    expect(dayLabel('2026-03-03', now, 'en-GB')).toBe('Yesterday')
  })

  it('shows the weekday and date, with the year only for another year', () => {
    expect(dayLabel('2026-03-01', now, 'en-GB')).toBe('Sunday 1 March')
    expect(dayLabel('2025-12-31', now, 'en-GB')).toBe('Wednesday, 31 December 2025')
  })
})

describe('findJumpTarget', () => {
  const keys = ['2026-03-10', '2026-03-04', '2026-02-20']

  it('finds the day itself', () => {
    expect(findJumpTarget(keys, '2026-03-04')).toBe('2026-03-04')
  })

  it('falls back to the nearest earlier day with meetings', () => {
    expect(findJumpTarget(keys, '2026-03-08')).toBe('2026-03-04')
  })

  it('goes to the newest day for a date after it, and the oldest for one before all', () => {
    expect(findJumpTarget(keys, '2026-04-01')).toBe('2026-03-10')
    expect(findJumpTarget(keys, '2025-01-01')).toBe('2026-02-20')
    expect(findJumpTarget([], '2026-03-04')).toBeNull()
  })
})
