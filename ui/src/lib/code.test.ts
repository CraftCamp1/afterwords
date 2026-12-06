import type { CodeRepo } from '../api/types'
import { cleanFolder, matchLocation, repoChangeText, repoStateText } from './code'

const repo = (patch: Partial<CodeRepo> = {}): CodeRepo => ({
  id: 1,
  name: 'parser-lab',
  path: 'C:\\code\\parser-lab',
  space: 'work',
  created_at: '2026-12-01T10:00:00Z',
  index_state: 'ready',
  index_error: null,
  last_indexed_at: '2026-12-01T10:05:00Z',
  file_count: 1204,
  symbol_count: 1,
  chunk_count: 3000,
  skipped_count: 12,
  truncated: false,
  ...patch,
})

describe('repoStateText', () => {
  it('says a first run and a later run differently', () => {
    expect(repoStateText(repo({ index_state: 'indexing', last_indexed_at: null }))).toMatch(/^Indexing the folder/)
    expect(repoStateText(repo({ index_state: 'indexing' }))).toBe('Indexing the changed files…')
    expect(repoStateText(repo({ index_state: 'indexing', index_progress: 0.416 }))).toBe('Indexing: 42% of the files gone through.')
  })

  it('gives the reason of a failed run as one sentence', () => {
    expect(repoStateText(repo({ index_state: 'failed', index_error: 'indexing failed (OSError).' }))).toBe(
      'Indexing failed (OSError).',
    )
    expect(repoStateText(repo({ index_state: 'failed', index_error: 'indexing was stopped; index again' }))).toBe(
      'Indexing failed: indexing was stopped; index again.',
    )
  })
})

describe('repoChangeText', () => {
  it('says nothing while the state stays, so a poll is quiet', () => {
    expect(repoChangeText(repo({ index_state: 'indexing' }), repo({ index_state: 'indexing', file_count: 5 }))).toBeNull()
  })

  it('names the repo and its counts when a run finishes', () => {
    expect(repoChangeText(repo({ index_state: 'indexing' }), repo())).toBe('parser-lab is indexed: 1,204 files, 1 symbol.')
    expect(repoChangeText(undefined, repo({ index_state: 'indexing' }))).toBe('Indexing parser-lab.')
  })
})

it('copies the relative path with the line, never the folder', () => {
  const match = { repo_id: 1, repo_name: 'parser-lab', path: 'src/lex.ts', symbol: null, kind: null, line: 7, score: 0.7 }
  expect(matchLocation(match)).toBe('src/lex.ts:7')
})

it('takes the quotes off a path copied from Explorer', () => {
  expect(cleanFolder('  "C:\\code\\parser-lab"  ')).toBe('C:\\code\\parser-lab')
  expect(cleanFolder('C:\\code\\x')).toBe('C:\\code\\x')
})
