import type { BatchExportRequest, BatchExportResult } from '../api/types'
import { addDays, parseDayKey, toOffsetIso, type DayKey } from './dates'

export interface BatchChoice {
  space: BatchExportRequest['space']
  tagId: number | null
  /** Local days, both included; empty for no limit. */
  from: DayKey
  to: DayKey
  target: BatchExportRequest['target']
}

/** The request for the choice, or why it cannot be sent yet. */
export function batchRequest(choice: BatchChoice): { request: BatchExportRequest } | { problem: string } {
  const from = choice.from ? parseDayKey(choice.from) : null
  const to = choice.to ? parseDayKey(choice.to) : null
  if ((choice.from && !from) || (choice.to && !to)) return { problem: 'Enter the dates as whole days.' }
  if (choice.tagId == null && !from && !to) return { problem: 'Choose a tag, dates or both.' }
  if (from && to && to < from) return { problem: 'The end date is before the start date.' }
  const end = choice.to && to ? parseDayKey(addDays(choice.to, 1)) : null
  return {
    request: {
      target: choice.target,
      space: choice.space,
      tag_id: choice.tagId,
      from: from ? toOffsetIso(from) : null,
      to: end ? toOffsetIso(end) : null,
    },
  }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** One line on what a batch export did; with every space chosen, how many came from each. */
export function batchResultText(result: BatchExportResult, space: BatchChoice['space']): string {
  if (result.matched === 0) return 'No meetings match.'
  const written = result.created + result.replaced
  const where = result.target === 'logseq' ? 'Logseq' : result.folder
  const head = written > 0 ? `Exported ${plural(written, 'meeting', 'meetings')} to ${where}` : 'Nothing was exported'
  const details: string[] = []
  if (space === 'all' && written > 0) details.push(result.spaces.map((s) => `${s.count} ${s.name}`).join(', '))
  if (result.created > 0 && result.replaced > 0) details.push(`${result.created} new, ${result.replaced} updated`)
  if (result.skipped > 0) details.push(`${plural(result.skipped, 'meeting', 'meetings')} still being processed left out`)
  if (result.failed > 0) details.push(`${plural(result.failed, 'meeting', 'meetings')} could not be written`)
  return details.length > 0 ? `${head}: ${details.join('; ')}.` : `${head}.`
}
