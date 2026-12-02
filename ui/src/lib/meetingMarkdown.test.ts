import { tagText } from './format'
import { meetingMarkdown } from './meetingMarkdown'

describe('meetingMarkdown', () => {
  const base = { title: ' Retro ', startedAt: '2026-03-04T09:00:00Z', durationMs: 45 * 60_000, notes: '', summary: null }

  it('puts the title, the time and length, your notes, then the summary', () => {
    const text = meetingMarkdown({ ...base, notes: 'Ask about the budget\n', summary: '## Decisions\n\n- Ship it' })
    const [title, meta, ...rest] = text.split('\n\n')
    expect(title).toBe('# Retro')
    expect(meta).toMatch(/, 45 min$/)
    expect(rest.join('\n\n')).toBe('## Your notes\n\nAsk about the budget\n\n## Decisions\n\n- Ship it\n')
  })

  it('gives a summary without its own heading one, and leaves out what is empty', () => {
    const text = meetingMarkdown({ ...base, durationMs: null, notes: '  ', summary: 'Short meeting.' })
    expect(text).not.toContain('Your notes')
    expect(text.endsWith('## Summary\n\nShort meeting.\n')).toBe(true)
  })
})

describe('tagText', () => {
  it('names up to two tags and counts the rest', () => {
    expect(tagText([])).toBe('')
    expect(tagText([{ name: 'Team' }, { name: 'Design' }])).toBe('Team, Design')
    expect(tagText([{ name: 'Team' }, { name: 'Design' }, { name: 'Vendor' }, { name: 'Drift' }])).toBe('Team, Design +2')
  })
})
