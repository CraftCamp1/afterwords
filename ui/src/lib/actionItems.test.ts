import type { ActionItem } from '../api/types'
import { dueGroup, dueHint, filterItems, formatDay, groupItems, linesIn, NO_OWNER, openCount, ownersOf, setDate, withoutLines } from './actionItems'

const item = (fields: Partial<ActionItem> & { id: number }): ActionItem => ({
  meeting_id: 1,
  position: 0,
  task: `Task ${fields.id}`,
  owner: null,
  due_text: null,
  due_date: null,
  due_approximate: false,
  done: false,
  done_at: null,
  source: 'summary',
  summary_id: 1,
  edited: false,
  owner_is_participant: false,
  in_summary: true,
  created_at: '2026-12-01T09:00:00Z',
  updated_at: '2026-12-01T09:00:00Z',
  meeting_title: 'Weekly sync',
  meeting_started_at: '2026-12-01T09:00:00Z',
  meeting_space: 'work',
  ...fields,
})

// A Wednesday.
const TODAY = new Date(2026, 11, 2, 15, 0)

describe('action item groups', () => {
  it('puts a due day in the past, this week up to Sunday, or later', () => {
    expect(dueGroup(item({ id: 1, due_date: '2026-12-01' }), TODAY)).toBe('overdue')
    expect(dueGroup(item({ id: 1, due_date: '2026-12-02' }), TODAY)).toBe('week')
    expect(dueGroup(item({ id: 1, due_date: '2026-12-06' }), TODAY)).toBe('week')
    expect(dueGroup(item({ id: 1, due_date: '2026-12-07' }), TODAY)).toBe('later')
    expect(dueGroup(item({ id: 1, due_text: 'soon' }), TODAY)).toBe('none')
    // On a Sunday the week ends today.
    expect(dueGroup(item({ id: 1, due_date: '2026-12-07' }), new Date(2026, 11, 6))).toBe('later')
  })

  it('orders open groups by due and done items latest first, leaving empty groups out', () => {
    const items = [
      item({ id: 1, due_date: '2026-12-05' }),
      item({ id: 2, due_date: '2026-12-03' }),
      item({ id: 3, done: true, done_at: '2026-11-20T10:00:00Z' }),
      item({ id: 4, done: true, done_at: '2026-11-30T10:00:00Z' }),
      item({ id: 5 }),
    ]
    const groups = groupItems(items, TODAY)
    expect(groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([
      ['week', [2, 1]],
      ['none', [5]],
      ['done', [4, 3]],
    ])
  })

  it('keeps a tick made on the page where the list shows it', () => {
    const items = [item({ id: 1, done: true }), item({ id: 2 })]
    const doneAs = new Map([[1, false]])
    expect(groupItems(items, TODAY, doneAs).map((g) => g.key)).toEqual(['none'])
    expect(filterItems(items, 'open', null, doneAs).map((i) => i.id)).toEqual([1, 2])
    expect(filterItems(items, 'done', null).map((i) => i.id)).toEqual([1])
  })

  it('filters by owner whatever the case, or by no owner', () => {
    const items = [item({ id: 1, owner: 'me' }), item({ id: 2, owner: 'Me ' }), item({ id: 3 }), item({ id: 4, owner: 'Speaker 1', done: true })]
    expect(ownersOf(items)).toEqual(['me', 'Speaker 1'])
    expect(filterItems(items, 'all', 'ME').map((i) => i.id)).toEqual([1, 2])
    expect(filterItems(items, 'all', NO_OWNER).map((i) => i.id)).toEqual([3])
    expect(openCount(items)).toBe(3)
    expect(openCount(undefined)).toBe(0)
  })

  it('counts an unsure owner as no owner', () => {
    const items = [item({ id: 1, owner: 'Kari' }), item({ id: 2, owner: 'Kari (unclear)' }), item({ id: 3, owner: 'probably Ola' })]
    expect(ownersOf(items)).toEqual(['Kari'])
    expect(filterItems(items, 'all', 'Kari').map((i) => i.id)).toEqual([1])
    expect(filterItems(items, 'all', NO_OWNER).map((i) => i.id)).toEqual([2, 3])
  })
})

describe('owner as a name alone', () => {
  it('leaves out what a summary wrote that is not a name, and keeps what a person typed', () => {
    const items = [
      item({ id: 1, owner: 'Kari took the lead' }),
      item({ id: 2, owner: 'Kari, with Ola' }),
      item({ id: 3, owner: 'the chair' }),
      item({ id: 4, owner: 'Speaker 2' }),
      item({ id: 5, owner: 'Kari Nordmann' }),
      item({ id: 6, owner: 'the team', edited: true }),
    ]
    expect(ownersOf(items)).toEqual(['Kari Nordmann', 'Speaker 2', 'the team'])
    expect(filterItems(items, 'all', NO_OWNER).map((i) => i.id)).toEqual([1, 2, 3])
  })
})

describe('due date', () => {
  it('counts a day only when it was chosen or said as a date', () => {
    const friday = item({ id: 1, due_text: 'Friday', due_date: '2026-12-04', due_approximate: true })
    expect(setDate(friday)).toBeNull()
    expect(dueHint(friday)).toBe('Friday')
    expect(dueGroup(friday, new Date(2026, 11, 20))).toBe('none')
    const chosen = item({ id: 2, due_text: '2026-12-04', due_date: '2026-12-04' })
    expect(setDate(chosen)).toBe('2026-12-04')
    expect(dueHint(chosen)).toBeNull()
    expect(dueHint(item({ id: 3, due_text: 'after the release' }))).toBe('after the release')
    expect(dueHint(item({ id: 4 }))).toBeNull()
    expect(formatDay('2026-12-04', 'en-GB')).toBe('Fri 4 Dec')
  })
})

describe('summary without its action items', () => {
  it('leaves out the given lines, also with Windows line breaks', () => {
    const md = '## Summary\r\nText\r\n## Action items\r\n- One\r\n## Open questions\r\n- Why'
    expect(withoutLines(md, [{ start: 2, end: 4 }])).toBe('## Summary\nText\n## Open questions\n- Why')
    expect(withoutLines(md, [])).toBe(md)
    expect(withoutLines(md, undefined)).toBe(md)
    expect(linesIn(md, [{ start: 2, end: 4 }])).toBe('## Action items\n- One')
    expect(linesIn(md, [])).toBe('')
  })
})
