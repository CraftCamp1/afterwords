import type { MeetingsQuery, Space } from '../api/types'

export type SpaceFilter = Space | 'all'

export interface Filters {
  space: SpaceFilter
  tagId: number | null
}

export const NO_FILTERS: Filters = { space: 'all', tagId: null }

/** Drops a tag filter whose tag no longer exists, so a deleted tag cannot filter out of sight. */
export function withoutMissingTag(filters: Filters, tagIds: readonly number[] | undefined): Filters {
  if (filters.tagId == null || !tagIds || tagIds.includes(filters.tagId)) return filters
  return filters.space === 'all' ? NO_FILTERS : { ...filters, tagId: null }
}

export function filtersToQuery(filters: Filters): MeetingsQuery {
  const query: MeetingsQuery = {}
  if (filters.space !== 'all') query.space = filters.space
  if (filters.tagId != null) query.tag_id = filters.tagId
  return query
}
