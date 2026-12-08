import type { MeetingsQuery } from '../api/types'

export interface Filters {
  tagId: number | null
  /** Only archived meetings; otherwise they are left out. */
  archived: boolean
}

export const NO_FILTERS: Filters = { tagId: null, archived: false }

/** Drops a tag filter whose tag no longer exists, so a deleted tag cannot filter out of sight. */
export function withoutMissingTag(filters: Filters, tagIds: readonly number[] | undefined): Filters {
  if (filters.tagId == null || !tagIds || tagIds.includes(filters.tagId)) return filters
  return filters.archived ? { ...filters, tagId: null } : NO_FILTERS
}

export function filtersToQuery(filters: Filters): MeetingsQuery {
  const query: MeetingsQuery = {}
  if (filters.tagId != null) query.tag_id = filters.tagId
  if (filters.archived) query.archived = 'only'
  return query
}
