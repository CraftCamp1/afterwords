import type { MeetingsQuery, Space } from '../api/types'

/** A space's key, or all for every space. */
export type SpaceFilter = Space

export interface Filters {
  space: SpaceFilter
  tagId: number | null
  /** Only archived meetings; otherwise they are left out. */
  archived: boolean
}

export const NO_FILTERS: Filters = { space: 'all', tagId: null, archived: false }

/** Drops a tag filter whose tag no longer exists, so a deleted tag cannot filter out of sight. */
export function withoutMissingTag(filters: Filters, tagIds: readonly number[] | undefined): Filters {
  if (filters.tagId == null || !tagIds || tagIds.includes(filters.tagId)) return filters
  return filters.space === 'all' && !filters.archived ? NO_FILTERS : { ...filters, tagId: null }
}

/** Shows every space again when the chosen one was removed. */
export function withoutMissingSpace(filters: Filters, spaceKeys: readonly Space[] | undefined): Filters {
  if (filters.space === 'all' || !spaceKeys || spaceKeys.includes(filters.space)) return filters
  return { ...filters, space: 'all' }
}

export function filtersToQuery(filters: Filters): MeetingsQuery {
  const query: MeetingsQuery = {}
  if (filters.space !== 'all') query.space = filters.space
  if (filters.tagId != null) query.tag_id = filters.tagId
  if (filters.archived) query.archived = 'only'
  return query
}
