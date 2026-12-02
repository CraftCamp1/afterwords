import type { SearchResults } from '../api/types'
import { MOCK_CONNECTION } from '../api/connection'
import { createMockServer } from './node'

const { server, db } = createMockServer('default')

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' })
})
afterAll(() => {
  server.close()
})

async function search(q: string): Promise<SearchResults> {
  const response = await fetch(`${MOCK_CONNECTION.baseUrl}/search`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${MOCK_CONNECTION.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q, limit: 20, offset: 0 }),
  })
  return (await response.json()) as SearchResults
}

const noteSnippet = (results: SearchResults) =>
  results.meetings[0]?.hits.find((h) => h.source === 'note')?.snippet ?? []
const text = (parts: { text: string }[]) => parts.map((p) => p.text).join('')

describe('mock search, as the service answers', () => {
  const meeting = db.meetings[0]
  if (!meeting) throw new Error('no meeting')
  const note = meeting.note

  afterEach(() => {
    meeting.note = note
  })

  it('counts 12 words, not 12 phrases', async () => {
    const results = await search(`"${'zz '.repeat(10)}" a b c`)
    expect(results.terms).toEqual(['zz', 'a', 'b'])
  })

  it('shows the line with the match, a link keeping its address', async () => {
    meeting.note = '- First line\n- See [the plan](https://wiki.test/kvarts)'
    expect(text(noteSnippet(await search('kvarts')))).toBe('See the plan (https://wiki.test/kvarts)')
  })

  it('shows all lines in one when the phrase crosses a line break', async () => {
    meeting.note = '- Ordne kvarts\n- plan nå'
    expect(text(noteSnippet(await search('"kvarts plan"')))).toBe('Ordne kvarts plan nå')
  })

  it('cuts a long line to 180 characters around the first match', async () => {
    meeting.note = `${'før '.repeat(60)}kvartsmøte ${'etter '.repeat(60)}`
    const parts = noteSnippet(await search('kvarts'))
    expect(parts.filter((p) => p.match).map((p) => p.text)).toEqual(['kvartsmøte'])
    // The service's answer for the same note.
    expect(text(parts)).toBe(`…${'før '.repeat(14)}kvartsmøte ${'etter '.repeat(17)}etter…`)
  })
})
