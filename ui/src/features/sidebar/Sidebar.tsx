import type { UseQueryResult } from '@tanstack/react-query'
import { use, type ReactNode } from 'react'
import { useActionItems, useSettings, useTags } from '../../api/queries'
import type { Job, Meeting, RecordingStatus } from '../../api/types'
import { Icon } from '../../components/Icon'
import { Menu } from '../../components/Menu'
import { openCount } from '../../lib/actionItems'
import { cx } from '../../lib/cx'
import { filtersToQuery, type Filters, type SpaceFilter } from '../../lib/filters'
import { hasRetention } from '../../lib/retention'
import type { HitFocus } from '../../lib/search'
import { MeetingList } from '../meetings/MeetingList'
import { SearchResults } from '../search/SearchResults'
import { SettingsNav } from '../settings/SettingsNav'
import { StartMeeting } from './NewMeeting'
import styles from './Sidebar.module.css'
import { SIDEBAR_FOLD_ID, SIDEBAR_ID, SIDEBAR_SHOW_ID, SidebarToggleContext } from './sidebarToggle'

const SPACE_ITEMS: { value: SpaceFilter; label: string }[] = [
  { value: 'all', label: 'All spaces' },
  { value: 'work', label: 'Work' },
  { value: 'personal', label: 'Personal' },
]

interface Props {
  /** Shown as an overlay; only matters in a narrow window. */
  open: boolean
  onClose: () => void
  /** Folds the side menu away; null where it is an overlay. */
  onFold: (() => void) | null
  /** Null while a recording cannot be started. */
  onRecord: (() => void) | null
  meetingsOpen: boolean
  onOpenMeetings: () => void
  filters: Filters
  onFiltersChange: (filters: Filters) => void
  settingsOpen: boolean
  onOpenSettings: () => void
  /** Shows a settings section from the overlay, which closes first. */
  onSettingsSection: (id: string) => void
  actionItemsOpen: boolean
  onOpenActionItems: () => void
  /** The search field, while it lives in the side menu: in a narrow window. */
  search: ReactNode
  query: string
  onClearSearch: () => void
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
  const { open, onClose, filters, onFiltersChange, settingsOpen, onOpenSettings, query } = props
  const tags = useTags()
  const activeTag = tags.data?.find((t) => t.id === filters.tagId)
  const searching = query.trim() !== ''
  const archiving = hasRetention(useSettings().data)
  // Settings put their own menu where the list stands; a search still shows its results.
  const listShown = searching || !settingsOpen
  const spaceLabel = SPACE_ITEMS.find((item) => item.value === filters.space)?.label ?? ''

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
        {props.onFold && (
          <button
            id={SIDEBAR_FOLD_ID}
            type="button"
            className={cx(styles.iconButton, 'press')}
            aria-label="Hide the side menu"
            title="Hide the side menu"
            onClick={props.onFold}
          >
            <Icon name="sidebar" size={17} />
          </button>
        )}
      </div>

      <StartMeeting onRecord={props.onRecord} onCreated={(id) => props.onOpen(id)} />

      {props.search}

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

      <div className={styles.nav}>
        <button
          type="button"
          className={cx(styles.navRow, props.meetingsOpen && styles.navRowOn, 'press')}
          aria-current={props.meetingsOpen ? 'page' : undefined}
          onClick={props.onOpenMeetings}
        >
          <span>Meetings</span>
        </button>
        <ActionItemsEntry space={filters.space} open={props.actionItemsOpen} onOpen={props.onOpenActionItems} />
      </div>

      {listShown && (
        <div className={styles.listHead}>
          <span className={styles.listTitle}>{searching ? 'Search results' : filters.archived ? 'Archived meetings' : 'Recent meetings'}</span>
          <Menu
            align="end"
            label="Meetings shown"
            buttonLabel={`Meetings shown: ${spaceLabel}`}
            buttonClassName={styles.spaceButton}
            button={
              <>
                <span>{spaceLabel}</span>
                <Icon name="chevron" size={12} />
              </>
            }
            items={[
              ...SPACE_ITEMS.map((item) => ({
                key: item.value,
                label: item.label,
                checked: filters.space === item.value,
                onSelect: () => onFiltersChange({ ...filters, space: item.value }),
              })),
              ...(archiving
                ? [
                    {
                      key: 'archived',
                      label: filters.archived ? 'Back to recent meetings' : 'Show archived meetings',
                      onSelect: () => onFiltersChange({ ...filters, archived: !filters.archived }),
                    },
                  ]
                : []),
            ]}
          />
        </div>
      )}

      {searching ? (
        <SearchResults
          q={query}
          query={filtersToQuery(filters)}
          filtered={filters.space !== 'all' || filters.tagId != null || filters.archived}
          archiving={archiving && !filters.archived}
          selectedId={props.selectedId}
          selectedFocus={props.selectedFocus}
          onOpen={props.onOpen}
          onClear={props.onClearSearch}
        />
      ) : settingsOpen ? (
        <SettingsNav
          place="side"
          absent={archiving ? [] : ['old-meetings']}
          onJump={open ? props.onSettingsSection : undefined}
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

      <button
        type="button"
        className={cx(styles.navRow, styles.settingsRow, settingsOpen && styles.navRowOn, 'press')}
        aria-current={settingsOpen ? 'page' : undefined}
        onClick={onOpenSettings}
      >
        <span className={styles.rowLead}>
          <Icon name="settings" size={16} />
          Settings
        </span>
      </button>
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
  const { open, away, show } = use(SidebarToggleContext)
  if (!away) return null
  return (
    <button
      id={SIDEBAR_SHOW_ID}
      type="button"
      className={cx(styles.showButton, 'press')}
      aria-label="Show meetings"
      aria-expanded={open}
      aria-controls={away === 'overlay' ? SIDEBAR_ID : undefined}
      onClick={show}
    >
      <Icon name="sidebar" size={17} />
    </button>
  )
}
