import { formatClock, formatLength, formatPercent, tagText } from './format'

describe('formatClock', () => {
  it('shows minutes and seconds, and hours when there are any', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(4_700)).toBe('0:04')
    expect(formatClock(12 * 60_000 + 30_000)).toBe('12:30')
    expect(formatClock(3_600_000 + 2 * 60_000 + 9_000)).toBe('1:02:09')
  })

  it('never goes negative', () => {
    expect(formatClock(-5000)).toBe('0:00')
  })
})

describe('formatLength', () => {
  it('rounds to minutes', () => {
    expect(formatLength(20_000)).toBe('under 1 min')
    expect(formatLength(42 * 60_000 + 10_000)).toBe('42 min')
    expect(formatLength(65 * 60_000)).toBe('1 h 05 min')
  })

  it('is empty when the length is unknown', () => {
    expect(formatLength(null)).toBe('')
    expect(formatLength(undefined)).toBe('')
  })
})

describe('formatPercent', () => {
  it('clamps to 0 to 100', () => {
    expect(formatPercent(0.404)).toBe('40%')
    expect(formatPercent(1.3)).toBe('100%')
    expect(formatPercent(-1)).toBe('0%')
  })
})

describe('tagText', () => {
  it('names up to two tags and counts the rest', () => {
    expect(tagText([])).toBe('')
    expect(tagText([{ name: 'Team' }, { name: 'Design' }])).toBe('Team, Design')
    expect(tagText([{ name: 'Team' }, { name: 'Design' }, { name: 'Vendor' }, { name: 'Drift' }])).toBe('Team, Design +2')
  })
})
