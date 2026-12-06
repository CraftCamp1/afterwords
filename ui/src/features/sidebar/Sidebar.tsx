import { isTauri } from '@tauri-apps/api/core'
import type { UseQueryResult } from '@tanstack/react-query'
import { use, useMemo, type KeyboardEvent, type ReactNode } from 'react'
import { useActionItems, useMeetings, useSeries, useSettings, useTags } from '../../api/queries'
import type { Job, Meeting, RecordingStatus } from '../../api/types'
import { Icon } from '../../components/Icon'
import { Menu, type MenuItem } from '../../components/Menu'
import { openCount } from '../../lib/actionItems'
import { APP_NAME } from '../../lib/appName'
import { cx } from '../../lib/cx'
import { filtersToQuery, type Filters, type SpaceFilter } from '../../lib/filters'
import { useSpaceChoices } from '../../lib/spaces'
import { hasRetention } from '../../lib/retention'
import type { HitFocus } from '../../lib/search'
import { usePendingDeletesState } from '../meeting/pendingDeletesContext'
import { MeetingList } from '../meetings/MeetingList'
import { SearchResults } from '../search/SearchResults'
import { SettingsNav } from '../settings/SettingsNav'
import { StartMeeting } from './NewMeeting'
import { SideTags } from './SideTags'
import styles from './Sidebar.module.css'
import { SIDEBAR_FOLD_ID, SIDEBAR_ID, SIDEBAR_SHOW_ID, SidebarToggleContext } from './sidebarToggle'

interface Props {
  /** Shown as an overlay; only matters in a narrow window. */
  open: boolean
  /** Being folded away: it slides out before it is taken off the page. */
  leaving?: boolean
  onClose: () => void
  /** Folds the side menu away; null where it is an overlay. */
  onFold: (() => void) | null
  /** Null while a recording cannot be started. */
  onRecord: (() => void) | null
  onImport: () => void
  meetingsOpen: boolean
  onOpenMeetings: () => void
  filters: Filters
  onFiltersChange: (filters: Filters) => void
  onOpenSettings: () => void
  /** The settings section shown; null outside Settings. */
  settingsSection: string | null
  onSettingsSection: (id: string) => void
  onLeaveSettings: () => void
  actionItemsOpen: boolean
  decisionsOpen: boolean
  onOpenDecisions: () => void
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
  const { open, onClose, filters, onFiltersChange, onOpenSettings, query } = props
  const settingsOpen = props.settingsSection != null
  const tags = useTags()
  const spaces = useSpaceChoices()
  const searching = query.trim() !== ''
  const archiving = hasRetention(useSettings().data)
  // The list without its tag filter; with no tag chosen this is the list's own request.
  const taggable = useMeetings(filtersToQuery({ ...filters, tagId: null }), !settingsOpen).data
  const { pending } = usePendingDeletesState()
  const tagCounts = useMemo(() => {
    if (!taggable) return null
    const counts = new Map<number, number>()
    for (const meeting of taggable) {
      if (pending.some((p) => p.id === meeting.id)) continue
      for (const tag of meeting.tags) counts.set(tag.id, (counts.get(tag.id) ?? 0) + 1)
    }
    return counts
  }, [taggable, pending])
  const count = props.meetings.data?.length
  const listTitle = searching
    ? 'Search results'
    : filters.archived
      ? 'Archived meetings'
      : filters.tagId != null && count != null
        ? `${count} ${count === 1 ? 'meeting' : 'meetings'}`
        : 'Recent meetings'
  const spaceItems: { value: SpaceFilter; label: string }[] = [{ value: 'all', label: 'All spaces' }, ...spaces.options]
  const spaceLabel = spaceItems.find((item) => item.value === filters.space)?.label ?? ''

  const showArchived = (archived: boolean) => {
    if (filters.archived !== archived) onFiltersChange({ ...filters, archived })
    props.onOpenMeetings()
  }
  // Archived meetings are a list of their own, chosen where the space is.
  const shownItems: MenuItem[] = archiving || filters.archived
    ? [
        { key: 'recent', group: 'Show', label: 'Recent', checked: !filters.archived, onSelect: () => onFiltersChange({ ...filters, archived: false }) },
        { key: 'archived', group: 'Show', label: 'Archived', checked: filters.archived, onSelect: () => onFiltersChange({ ...filters, archived: true }) },
      ]
    : []

  const frame = {
    id: SIDEBAR_ID,
    className: styles.sidebar,
    'data-open': open || undefined,
    'data-leaving': props.leaving ? true : undefined,
    'aria-label': 'Meetings and settings',
    onKeyDown: (event: KeyboardEvent) => {
      if (open && event.key === 'Escape' && !event.defaultPrevented) onClose()
    },
  }

  // Settings take the whole side menu: the way back, then the sections.
  if (props.settingsSection != null)
    return (
      <nav {...frame}>
        <button type="button" className={cx(styles.navRow, styles.backRow, 'press')} onClick={props.onLeaveSettings}>
          <span className={styles.rowLead}>
            <Icon name="back" size={16} />
            Back to meetings
          </span>
        </button>
        <p className={styles.settingsTitle}>Settings</p>
        <SettingsNav
          current={props.settingsSection}
          absent={archiving ? [] : ['old-meetings']}
          onOpen={props.onSettingsSection}
        />
      </nav>
    )

  return (
    <nav {...frame}>
      {/* The desktop window says the name in its top bar. */}
      {!isTauri() && <span className={styles.brand}>{APP_NAME}</span>}

      <div className={styles.startRow}>
        <StartMeeting
          onRecord={props.onRecord}
          onImport={props.onImport}
          onCreated={(id) => props.onOpen(id)}
          onCompare={(id) => props.onOpen(id, { tab: 'others', line: null })}
        />
        {props.onFold && (
          <button
            id={SIDEBAR_FOLD_ID}
            type="button"
            className={cx(styles.foldButton, 'press')}
            aria-label="Hide the side menu"
            title="Hide the side menu"
            onClick={props.onFold}
          >
            <Icon name="sidebar" size={18} />
          </button>
        )}
      </div>

      {props.search}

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
        <DecisionLogEntry open={props.decisionsOpen} onOpen={props.onOpenDecisions} />
      </div>

      <div className={styles.rule} />

      <div className={styles.listHead}>
        <span className={styles.listTitle}>{listTitle}</span>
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
            ...shownItems,
            ...spaceItems.map((item) => ({
              key: item.value,
              group: archiving || filters.archived ? 'Space' : undefined,
              label: item.label,
              checked: filters.space === item.value,
              onSelect: () => onFiltersChange({ ...filters, space: item.value }),
            })),
          ]}
        />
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
          onClear={props.onClearSearch}
        />
      ) : (
        <MeetingList
          meetings={props.meetings}
          archivedCount={props.archivedCount}
          onShowArchived={() => showArchived(true)}
          filters={filters}
          liveJobs={props.liveJobs}
          recording={props.recording}
          selectedId={props.selectedId}
          onSelect={(id) => props.onOpen(id)}
        />
      )}

      {tags.data && tagCounts && (
        <SideTags
          tags={tags.data}
          counts={tagCounts}
          activeId={filters.tagId}
          onPick={(tagId) => onFiltersChange({ ...filters, tagId })}
          before={<div className={styles.rule} />}
        />
      )}

      <button
        type="button"
        className={cx(styles.navRow, styles.settingsRow, 'press')}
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

/** Shown once a meeting series exists; series are made on a meeting's Decisions tab. */
function DecisionLogEntry({ open, onOpen }: { open: boolean; onOpen: () => void }) {
  const series = useSeries()
  if (!open && !series.data?.length) return null
  return (
    <button
      type="button"
      className={cx(styles.navRow, open && styles.navRowOn, 'press')}
      aria-current={open ? 'page' : undefined}
      onClick={onOpen}
    >
      <span>Decision log</span>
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
