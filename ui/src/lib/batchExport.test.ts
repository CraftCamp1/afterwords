import type { BatchExportResult } from '../api/types'
import { batchRequest, batchResultText } from './batchExport'

describe('batchRequest', () => {
  const none = { space: 'work' as const, tagId: null, from: '', to: '', target: 'file' as const }

  it('needs a tag or a date', () => {
    expect(batchRequest(none)).toEqual({ problem: 'Choose a tag, dates or both.' })
    expect(batchRequest({ ...none, tagId: 3 })).toEqual({
      request: { target: 'file', space: 'work', tag_id: 3, from: null, to: null },
    })
  })

  it('takes whole local days, the last one included', () => {
    const built = batchRequest({ ...none, space: 'all', from: '2026-03-28', to: '2026-03-29', target: 'logseq' })
    // Oslo moves to summer time in the night to 30 March.
    expect(built).toEqual({
      request: {
        target: 'logseq',
        space: 'all',
        tag_id: null,
        from: '2026-03-28T00:00:00+01:00',
        to: '2026-03-30T00:00:00+02:00',
      },
    })
  })

  it('refuses an end before the start and dates that are not days', () => {
    expect(batchRequest({ ...none, from: '2026-03-10', to: '2026-03-01' })).toEqual({
      problem: 'The end date is before the start date.',
    })
    expect(batchRequest({ ...none, from: '2026-02-30' })).toEqual({ problem: 'Enter the dates as whole days.' })
  })
})

describe('batchResultText', () => {
  const result = (r: Partial<BatchExportResult>): BatchExportResult => ({
    target: 'file',
    folder: 'D:\\Exports',
    matched: 0,
    created: 0,
    replaced: 0,
    skipped: 0,
    failed: 0,
    spaces: [],
    ...r,
  })

  it('says what was written and where', () => {
    expect(batchResultText(result({}), 'work')).toBe('No meetings match.')
    expect(batchResultText(result({ matched: 1, created: 1 }), 'work')).toBe('Exported 1 meeting to D:\\Exports.')
    expect(batchResultText(result({ matched: 4, created: 2, replaced: 1, skipped: 1 }), 'work')).toBe(
      'Exported 3 meetings to D:\\Exports: 2 new, 1 updated; 1 meeting still being processed left out.',
    )
    expect(batchResultText(result({ target: 'logseq', matched: 2, failed: 2 }), 'personal')).toBe(
      'Nothing was exported: 2 meetings could not be written.',
    )
  })

  it('counts each space when all were chosen', () => {
    expect(batchResultText(result({ matched: 3, created: 3, spaces: [{ space: 'work', name: 'Work', count: 2 }, { space: 'side', name: 'Side project', count: 1 }] }), 'all')).toBe(
      'Exported 3 meetings to D:\\Exports: 2 Work, 1 Side project.',
    )
  })
})
