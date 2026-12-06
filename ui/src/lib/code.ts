import type { CodeMatch, CodeRepo } from '../api/types'

const count = (n: number, one: string, many: string) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`

export function repoCounts(repo: CodeRepo): string {
  return `${count(repo.file_count, 'file', 'files')}, ${count(repo.symbol_count, 'symbol', 'symbols')}`
}

/** The index state in words, for the row. */
export function repoStateText(repo: CodeRepo): string {
  switch (repo.index_state) {
    case 'new':
      return 'Waiting to be indexed.'
    case 'indexing':
      if (repo.index_progress != null) return `Indexing: ${Math.round(repo.index_progress * 100)}% of the files gone through.`
      return repo.last_indexed_at ? 'Indexing the changed files…' : 'Indexing the folder, this can take a few minutes…'
    case 'ready':
      return 'Indexed.'
    case 'missing':
      return 'The folder is not there. The last index is kept.'
    case 'failed': {
      const reason = (repo.index_error ?? 'no reason given').replace(/\.$/, '')
      // The service's own reason may already start with the same words.
      return /^indexing failed/i.test(reason) ? `Indexing failed${reason.slice(15)}.` : `Indexing failed: ${reason}.`
    }
  }
}

/** What to announce when a repo's state moves; null when it did not, so a poll says nothing. */
export function repoChangeText(before: CodeRepo | undefined, after: CodeRepo): string | null {
  if (before?.index_state === after.index_state) return null
  switch (after.index_state) {
    case 'indexing':
      return `Indexing ${after.name}.`
    case 'ready':
      return `${after.name} is indexed: ${repoCounts(after)}.`
    case 'missing':
      return `${after.name}: the folder is not there.`
    case 'failed':
      return `${after.name} could not be indexed.`
    case 'new':
      return null
  }
}

/** Where a match is, relative to its repo folder: what Copy path puts on the clipboard. */
export function matchLocation(match: CodeMatch): string {
  return `${match.path}:${match.line}`
}

/** A path pasted from Explorer's "Copy as path" comes in double quotes. */
export function cleanFolder(text: string): string {
  return text.trim().replace(/^"(.*)"$/, '$1').trim()
}
