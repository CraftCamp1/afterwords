import type { MeetingsQuery, Space } from '../api/types'
import { addDays, dayStartIso, parseDayKey, type DayKey } from './dates'

export type SpaceFilter = Space | 'all'

export interface Filters {
  space: SpaceFilter
  tagId: number | null
  /** First day shown, inclusive. */
  from: DayKey | null
  /** Last day shown, inclusive: the query sends the start of the next day as the exclusive `to`. */
  to: DayKey | null
}

export const NO_FILTERS: Filters = { space: 'all', tagId: null, from: null, to: null }

/** Drops a tag filter whose tag no longer exists, so a deleted tag cannot filter out of sight. */
export function withoutMissingTag(filters: Filters, tagIds: readonly number[] | undefined): Filters {
  if (filters.tagId == null || !tagIds || tagIds.includes(filters.tagId)) return filters
  const next = { ...filters, tagId: null }
  return next.space === 'all' && next.from == null && next.to == null ? NO_FILTERS : next
}

export function filtersToQuery(filters: Filters): MeetingsQuery {
  const query: MeetingsQuery = {}
  if (filters.space !== 'all') query.space = filters.space
  if (filters.tagId != null) query.tag_id = filters.tagId
  const from = filters.from && parseDayKey(filters.from) ? filters.from : null
  const to = filters.to && parseDayKey(filters.to) ? filters.to : null
  if (from && to && from > to) {
    // A reversed range is read as the same range the right way round.
    query.from = dayStartIso(to)
    query.to = dayStartIso(addDays(from, 1))
    return query
  }
  if (from) query.from = dayStartIso(from)
  if (to) query.to = dayStartIso(addDays(to, 1))
  return query
}

export function hasDateRange(filters: Filters): boolean {
  return filters.from != null || filters.to != null
}
