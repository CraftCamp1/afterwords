import { useRef, type KeyboardEvent } from 'react'
import { useSearch } from '../../api/queries'
import type { MeetingsQuery, SearchHit, SearchMeeting, Tag } from '../../api/types'
import { Button } from '../../components/Button'
import { EmptyState, ErrorState, Loading } from '../../components/States'
import { TagDot } from '../../components/TagDot'
import { cx } from '../../lib/cx'
import { dayKey, dayLabel } from '../../lib/dates'
import { hasDateRange, type Filters } from '../../lib/filters'
import { formatTime, formatTimestamp } from '../../lib/format'
import { canSearch, hitFocus, SOURCE_LABEL, type HitFocus } from '../../lib/search'
import { useToday } from '../../lib/useToday'
import { ListFilters } from '../meetings/ListFilters'
import list from '../meetings/MeetingList.module.css'
import { SEARCH_INPUT_ID } from '../sidebar/searchFocus'
import styles from './SearchResults.module.css'

interface Props {
  q: string
  query: MeetingsQuery
  filters: Filters
  onFiltersChange: (filters: Filters) => void
  activeTag: Tag | undefined
  selectedId: number | null
  selectedFocus: HitFocus | null
  onOpen: (meetingId: number, focus: HitFocus | null) => void
}

const SPACE_TITLE = { all: 'all meetings', work: 'Work', personal: 'Personal' } as const

export function SearchResults({ q, query, filters, onFiltersChange, activeTag, selectedId, selectedFocus, onOpen }: Props) {
  const ready = canSearch(q)
  const results = useSearch(q.trim(), query, ready)
  const listRef = useRef<HTMLDivElement>(null)
  const now = useToday()
  const pages = ready ? results.data?.pages : undefined
  const found = pages?.flatMap((page) => page.meetings) ?? []
  const total = pages?.[0]?.total
  const updating = ready && results.isPlaceholderData
  const filtered = filters.space !== 'all' || filters.tagId != null || hasDateRange(filters)

  // Up and Down move through meetings and hits; Up from the first goes back to the search box.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-search-result]') ?? [])]
    const index = items.findIndex((el) => el === document.activeElement)
    if (index < 0) return
    event.preventDefault()
    if (event.key === 'ArrowUp' && index === 0) {
      document.getElementById(SEARCH_INPUT_ID)?.focus()
      return
    }
    items[event.key === 'ArrowDown' ? Math.min(items.length - 1, index + 1) : index - 1]?.focus()
  }

  return (
    <section className={list.column} aria-labelledby="list-title">
      <div className={list.header}>
        <div className={list.titleRow}>
          <h1 id="list-title" className={list.title}>
            Search
          </h1>
          {ready && (updating || (results.isFetching && total == null)) ? (
            <span className={list.count}>Searching…</span>
          ) : (
            total != null && (
              <span className={cx(list.count, 'num')}>
                {total} {total === 1 ? 'meeting' : 'meetings'}
              </span>
            )
          )}
        </div>
        <p className={styles.scope}>In {SPACE_TITLE[filters.space]}</p>
        <ListFilters filters={filters} onChange={onFiltersChange} activeTag={activeTag} />
      </div>

      <div className={cx(list.scroll, updating && list.updating)} ref={listRef} onKeyDown={onKeyDown} aria-busy={updating}>
        {!ready && (
          <EmptyState title="Keep typing">
            <p>Type at least two letters. Transcripts, summaries and your notes are searched.</p>
          </EmptyState>
        )}
        {ready && results.isPending && <Loading label="Searching" />}
        {ready && results.isError && !results.data && (
          <ErrorState title="The search failed" error={results.error} onRetry={() => void results.refetch()} />
        )}
        {total === 0 && (
          <EmptyState title={`No matches for “${q.trim()}”`}>
            <p>
              {filtered
                ? 'Nothing in this space, tag or date range has every word. Try fewer words or clear the filters.'
                : 'No transcript, summary or note has every word. Try fewer words or the start of a word.'}
            </p>
          </EmptyState>
        )}
        {found.length > 0 && (
          <ul className={styles.results} aria-label="Search results">
            {found.map((result) => (
              <li key={result.meeting.id}>
                <Result
                  result={result}
                  now={now}
                  showSpace={filters.space === 'all'}
                  selected={result.meeting.id === selectedId}
                  selectedFocus={result.meeting.id === selectedId ? selectedFocus : null}
                  onOpen={onOpen}
                />
              </li>
            ))}
          </ul>
        )}
        {ready && results.hasNextPage && (
          <div className={styles.more}>
            <Button size="sm" onClick={() => void results.fetchNextPage()} disabled={results.isFetchingNextPage}>
              {results.isFetchingNextPage ? 'Loading…' : 'Show more meetings'}
            </Button>
          </div>
        )}
        {ready && results.isFetchNextPageError && (
          <p className={styles.error} role="alert">
            More results could not be loaded.
          </p>
        )}
      </div>
    </section>
  )
}

interface ResultProps {
  result: SearchMeeting
  now: Date
  showSpace: boolean
  selected: boolean
  selectedFocus: HitFocus | null
  onOpen: (meetingId: number, focus: HitFocus | null) => void
}

function Result({ result, now, showSpace, selected, selectedFocus, onOpen }: ResultProps) {
  const { meeting, hits, hit_count } = result
  const started = new Date(meeting.started_at)
  const more = hit_count - hits.length
  const headingId = `result-${meeting.id}`
  const meetingCurrent = selected && !selectedFocus
  return (
    <section aria-labelledby={headingId}>
      <button
        type="button"
        data-search-result
        className={cx(styles.meeting, meetingCurrent && styles.selected)}
        aria-current={meetingCurrent ? 'true' : undefined}
        onClick={() => onOpen(meeting.id, null)}
      >
        <span id={headingId} className={styles.title}>
          {meeting.title}
        </span>
        <span className={styles.meta}>
          <span>{dayLabel(dayKey(started), now)}</span>
          <span className="num">{formatTime(started)}</span>
          {showSpace && meeting.space === 'personal' && <span>Personal</span>}
          {meeting.tags.slice(0, 2).map((tag) => (
            <span key={tag.id} className={styles.tag}>
              <TagDot color={tag.color} />
              {tag.name}
            </span>
          ))}
        </span>
      </button>
      <ul className={styles.hits}>
        {hits.map((hit) => {
          const focus = hitFocus(hit)
          const current = selectedFocus?.tab === focus.tab && selectedFocus.line === focus.line
          return (
            <li key={`${hit.source}-${String(hit.segment_id)}`}>
              <button
                type="button"
                data-search-result
                className={cx(styles.hit, current && styles.selected)}
                aria-current={current ? 'true' : undefined}
                onClick={() => onOpen(meeting.id, focus)}
              >
                <HitSource hit={hit} />
                <span className={styles.snippet}>
                  {hit.snippet.map((part, i) => (part.match ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>))}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {more > 0 && (
        <p className={styles.moreHits}>
          <span className="num">{more}</span> more {more === 1 ? 'match' : 'matches'} in this meeting
        </p>
      )}
    </section>
  )
}

function HitSource({ hit }: { hit: SearchHit }) {
  return (
    <span className={styles.source}>
      <span>{SOURCE_LABEL[hit.source]}</span>
      {hit.start_ms != null && <span className="num">{formatTimestamp(hit.start_ms)}</span>}
      {hit.speaker && <span className={styles.speaker}>{hit.speaker}</span>}
    </span>
  )
}
