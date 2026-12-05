import { useId, useMemo, useState } from 'react'
import { useActionItemActions, useActionItems } from '../../api/queries'
import type { ActionItem } from '../../api/types'
import { Icon } from '../../components/Icon'
import { ErrorState, Loading } from '../../components/States'
import {
  filterItems,
  GROUP_TITLES,
  groupItems,
  NO_OWNER,
  ownersOf,
  type Group,
  type StateFilter,
} from '../../lib/actionItems'
import { cx } from '../../lib/cx'
import type { SpaceFilter } from '../../lib/filters'
import { useSpaceChoices } from '../../lib/spaces'
import { useToday } from '../../lib/useToday'
import controls from '../../styles/controls.module.css'
import { SidebarButton } from '../sidebar/Sidebar'
import { ActionItemRow } from './ActionItemRow'
import styles from './ActionItems.module.css'
import { useTicks } from './useTicks'

const STATES: { value: StateFilter; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'done', label: 'Done' },
  { value: 'all', label: 'All' },
]

const TITLE_ID = 'action-items-title'
const focusTitle = () => document.getElementById(TITLE_ID)?.focus()

/** Action items across meetings, in the space chosen in the sidebar. */
export function ActionItemsPage({ space }: { space: SpaceFilter }) {
  const items = useActionItems(space === 'all' ? {} : { space })
  const [state, setState] = useState<StateFilter>('open')
  const [owner, setOwner] = useState<string | null>(null)
  const filterKey = `${space}|${state}|${owner ?? ''}`
  const ticks = useTicks(filterKey)
  const [announcement, setAnnouncement] = useState('')
  const today = useToday()
  const ownerId = useId()

  const all = useMemo(() => items.data ?? [], [items.data])
  const owners = useMemo(() => ownersOf(all), [all])
  const anyWithoutOwner = all.some((i) => !i.owner)
  // A chosen owner whose items are all gone (or in the other space) stops filtering.
  const shownOwner = owner === null || owner === NO_OWNER || owners.some((o) => o.toLocaleLowerCase() === owner.toLocaleLowerCase()) ? owner : null
  const shown = filterItems(all, state, shownOwner, ticks.doneAs)
  const groups = groupItems(shown, today, ticks.doneAs)
  const spaces = useSpaceChoices()
  const spaceName = space === 'all' ? null : spaces.nameOf(space) || null

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <SidebarButton />
      </div>
      <div className={styles.scroll}>
        <div className={styles.reading}>
          <h1 id={TITLE_ID} className={styles.pageTitle} tabIndex={-1}>
            Action items
          </h1>
          <div className={styles.filters}>
            <div role="group" aria-label="Show" className={styles.states}>
              {STATES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className={cx(styles.stateButton, state === s.value && styles.stateOn, 'press')}
                  aria-pressed={state === s.value}
                  onClick={() => setState(s.value)}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {(owners.length > 0 || anyWithoutOwner) && (
              <div className={styles.ownerField}>
                <label htmlFor={ownerId}>Owner</label>
                <select
                  id={ownerId}
                  className={cx(controls.select, styles.ownerSelect)}
                  value={shownOwner ?? '*'}
                  onChange={(e) => setOwner(e.target.value === '*' ? null : e.target.value)}
                >
                  <option value="*">Everyone</option>
                  {owners.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                  {anyWithoutOwner && <option value={NO_OWNER}>No owner</option>}
                </select>
              </div>
            )}
            {spaceName && <p className={styles.spaceNote}>{spaceName} meetings only</p>}
          </div>

          {ticks.error && (
            <p className={styles.error} role="alert">
              {ticks.error}
            </p>
          )}
          {items.isPending && <Loading label="Loading action items" />}
          {items.isError && <ErrorState title="Action items could not be loaded" error={items.error} onRetry={() => void items.refetch()} />}
          {items.data && groups.length === 0 && <p className={styles.empty}>{emptyText(all, state, shownOwner, spaceName)}</p>}
          {groups.map((group) => (
            <GroupView
              key={group.key}
              group={group}
              // On Done, the done items are the list itself.
              collapsible={group.key === 'done' && state !== 'done'}
              today={today}
              owners={owners}
              ticks={ticks}
              onDeleted={() => setAnnouncement('Action item deleted.')}
            />
          ))}
          <div className="visually-hidden" role="status">
            {announcement}
          </div>
        </div>
      </div>
    </div>
  )
}

function emptyText(all: readonly ActionItem[], state: StateFilter, owner: string | null, spaceName: string | null): string {
  if (all.length === 0) {
    const where = spaceName ? ` in ${spaceName} meetings` : ''
    return `No action items${where} yet. They are taken from each meeting's summary, and you can add your own on a meeting's page.`
  }
  const who = owner === null ? '' : owner === NO_OWNER ? ' without an owner' : ` for ${owner}`
  if (state === 'open') return `Nothing open${who}. Everything is done.`
  if (state === 'done') return `Nothing done${who} yet.`
  return `No action items${who}.`
}

interface GroupProps {
  group: Group
  collapsible: boolean
  today: Date
  owners: readonly string[]
  ticks: ReturnType<typeof useTicks>
  onDeleted: () => void
}

function GroupView({ group, collapsible, today, owners, ticks, onDeleted }: GroupProps) {
  const [open, setOpen] = useState(false)
  const headingId = useId()
  const listId = useId()
  const title = GROUP_TITLES[group.key]
  const expanded = !collapsible || open

  return (
    <section className={styles.group} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.groupTitle} tabIndex={-1}>
        {collapsible ? (
          <button
            type="button"
            className={cx(styles.doneToggle, 'press')}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen(!open)}
          >
            <span className={cx(styles.chevron, open && styles.chevronOpen)} aria-hidden="true">
              <Icon name="chevron" size={12} />
            </span>
            {title}
            <span className={styles.count}>{group.items.length}</span>
          </button>
        ) : (
          <>
            {title}
            <span className={styles.count}>{group.items.length}</span>
          </>
        )}
      </h2>
      {expanded && (
        <ul id={listId} className={styles.list}>
          {group.items.map((item) => (
            <li key={item.id}>
              <ItemRow
                item={item}
                today={today}
                owners={owners}
                ticks={ticks}
                onDeleted={() => {
                  onDeleted()
                  // The group is gone with its last item; the page title is always there.
                  window.setTimeout(() => {
                    const heading = document.getElementById(headingId)
                    if (heading) heading.focus()
                    else focusTitle()
                  }, 0)
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function ItemRow({ item, today, owners, ticks, onDeleted }: { item: ActionItem; today: Date; owners: readonly string[]; ticks: ReturnType<typeof useTicks>; onDeleted: () => void }) {
  const { update, remove } = useActionItemActions()
  return (
    <ActionItemRow
      item={item}
      done={item.done}
      today={today}
      showMeeting
      owners={owners}
      onTick={(done) => ticks.tick(item, done)}
      onSave={(patch) => update.mutateAsync({ item, patch })}
      onDelete={() => remove.mutateAsync(item).then(onDeleted)}
      focusInstead={focusTitle}
    />
  )
}
