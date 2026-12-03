import type { UseQueryResult } from '@tanstack/react-query'
import { use } from 'react'
import { useActionItems, useSettings, useTags } from '../../api/queries'
import type { Job, Meeting, RecordingStatus } from '../../api/types'
import { Icon } from '../../components/Icon'
import { openCount } from '../../lib/actionItems'
import { cx } from '../../lib/cx'
import { filtersToQuery, type Filters, type SpaceFilter } from '../../lib/filters'
import { hasRetention } from '../../lib/retention'
import type { HitFocus } from '../../lib/search'
import { MeetingList } from '../meetings/MeetingList'
import { SearchResults } from '../search/SearchResults'
import { NewMeetingButton } from './NewMeeting'
import { SearchBox } from './SearchBox'
import styles from './Sidebar.module.css'
import { SIDEBAR_ID, SidebarToggleContext } from './sidebarToggle'

const SPACE_ITEMS: { value: SpaceFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'work', label: 'Work' },
  { value: 'personal', label: 'Personal' },
]

interface Props {
  /** Shown as an overlay; only matters in a narrow window. */
  open: boolean
  onClose: () => void
  filters: Filters
  onFiltersChange: (filters: Filters) => void
  settingsOpen: boolean
  onOpenSettings: () => void
  actionItemsOpen: boolean
  onOpenActionItems: () => void
  query: string
  onSearch: (query: string) => void
  meetings: UseQueryResult<Meeting[]>
  /** Archived meetings, counted only when the list is empty without any filter. */
  archivedCount: number
  liveJobs: Map<number, Job>
  recording: RecordingStatus | undefined
  selectedId: number | null
  selectedFocus: HitFocus | null
  onOpen: (id: number, focus?: HitFocus | null) => void
}

export function Sidebar(props: Props) {
  const { open, onClose, filters, onFiltersChange, settingsOpen, onOpenSettings, query, onSearch } = props
  const tags = useTags()
  const activeTag = tags.data?.find((t) => t.id === filters.tagId)
  const searching = query.trim() !== ''
  const archiving = hasRetention(useSettings().data)

  return (
    <nav
      id={SIDEBAR_ID}
      className={styles.sidebar}
      data-open={open || undefined}
      aria-label="Meetings and settings"
      onKeyDown={(event) => {
        if (open && event.key === 'Escape' && !event.defaultPrevented) onClose()
      }}
    >
      <div className={styles.header}>
        <span className={styles.brand}>Meeting notes</span>
        <div className={styles.headerActions}>
          <NewMeetingButton onCreated={(id) => props.onOpen(id)} />
          <button
            type="button"
            className={cx(styles.iconButton, settingsOpen && styles.iconButtonOn, 'press')}
            aria-label="Settings"
            aria-current={settingsOpen ? 'page' : undefined}
            onClick={onOpenSettings}
          >
            <Icon name="settings" size={17} />
          </button>
        </div>
      </div>

      <SearchBox
        query={query}
        onSearch={onSearch}
        tags={tags.data ?? []}
        activeTagId={filters.tagId}
        onPickTag={(tagId) => onFiltersChange({ ...filters, tagId })}
      />

      {activeTag && (
        <div className={styles.activeFilters}>
          <button
            type="button"
            className={cx(styles.tagPill, 'press')}
            aria-label={`Remove the ${activeTag.name} filter`}
            onClick={() => onFiltersChange({ ...filters, tagId: null })}
          >
            <span>{activeTag.name}</span>
            <Icon name="close" size={12} />
          </button>
        </div>
      )}

      <ActionItemsEntry space={filters.space} open={props.actionItemsOpen} onOpen={props.onOpenActionItems} />

      <div className={styles.spaces}>
        <div role="group" aria-label="Space" className={styles.spaceGroup}>
          {SPACE_ITEMS.map((item) => {
            const on = filters.space === item.value
            return (
              <button
                key={item.value}
                type="button"
                className={cx(styles.space, on && styles.spaceOn, 'press')}
                aria-pressed={on}
                onClick={() => onFiltersChange({ ...filters, space: item.value })}
              >
                {item.label}
              </button>
            )
          })}
        </div>
        {archiving && (
          <button
            type="button"
            className={cx(styles.space, filters.archived && styles.spaceOn, 'press')}
            aria-pressed={filters.archived}
            onClick={() => onFiltersChange({ ...filters, archived: !filters.archived })}
          >
            Archived
          </button>
        )}
      </div>

      {searching ? (
        <SearchResults
          q={query}
          query={filtersToQuery(filters)}
          filtered={filters.space !== 'all' || filters.tagId != null || filters.archived}
          archiving={archiving && !filters.archived}
          selectedId={props.selectedId}
          selectedFocus={props.selectedFocus}
          onOpen={props.onOpen}
          onClear={() => onSearch('')}
        />
      ) : (
        <MeetingList
          meetings={props.meetings}
          archivedCount={props.archivedCount}
          onShowArchived={() => onFiltersChange({ ...filters, archived: true })}
          filters={filters}
          liveJobs={props.liveJobs}
          recording={props.recording}
          selectedId={props.selectedId}
          onSelect={(id) => props.onOpen(id)}
        />
      )}
    </nav>
  )
}

/** Opens the action items page; the number is the open items in the chosen space. */
function ActionItemsEntry({ space, open, onOpen }: { space: SpaceFilter; open: boolean; onOpen: () => void }) {
  const items = useActionItems(space === 'all' ? {} : { space })
  const count = openCount(items.data)
  return (
    <button
      type="button"
      className={cx(styles.navRow, open && styles.navRowOn, 'press')}
      aria-current={open ? 'page' : undefined}
      onClick={onOpen}
    >
      <span>Action items</span>
      {count > 0 && (
        <span className={styles.navCount}>
          {count}
          <span className="visually-hidden"> open</span>
        </span>
      )}
    </button>
  )
}

export function SidebarButton() {
  const { open, show } = use(SidebarToggleContext)
  return (
    <button
      type="button"
      className={cx(styles.showButton, 'press')}
      aria-label="Show meetings"
      aria-expanded={open}
      aria-controls={SIDEBAR_ID}
      onClick={show}
    >
      <Icon name="sidebar" size={17} />
    </button>
  )
}
