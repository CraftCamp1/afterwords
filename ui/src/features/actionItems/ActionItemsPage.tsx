import { useId, useMemo, useRef, useState } from 'react'
import { useActionItemActions, useActionItems } from '../../api/queries'
import { errorText } from '../../api/errors'
import type { ActionItem } from '../../api/types'
import { Button } from '../../components/Button'
import { Dialog } from '../../components/Dialog'
import { Icon } from '../../components/Icon'
import { ErrorState, Loading } from '../../components/States'
import {
  filterItems,
  GROUP_TITLES,
  groupItems,
  NO_OWNER,
  ownerOf,
  ownersOf,
  type Group,
  type StateFilter,
} from '../../lib/actionItems'
import { cx } from '../../lib/cx'
import { useToday } from '../../lib/useToday'
import controls from '../../styles/controls.module.css'
import { SidebarButton } from '../sidebar/Sidebar'
import { ActionItemRow, MAX_FIELD_CHARS } from './ActionItemRow'
import styles from './ActionItems.module.css'
import { useColumnSizing } from './useColumnSizing'
import { useTicks } from './useTicks'

const STATES: { value: StateFilter; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'done', label: 'Done' },
  { value: 'all', label: 'All' },
]

const TITLE_ID = 'action-items-title'
const focusTitle = () => document.getElementById(TITLE_ID)?.focus()

/** Action items across meetings. */
export function ActionItemsPage() {
  const items = useActionItems({})
  const [state, setState] = useState<StateFilter>('open')
  const [owner, setOwner] = useState<string | null>(null)
  const filterKey = `${state}|${owner ?? ''}`
  const ticks = useTicks(filterKey)
  const [announcement, setAnnouncement] = useState('')
  const today = useToday()
  const ownerId = useId()

  const all = useMemo(() => items.data ?? [], [items.data])
  const owners = useMemo(() => ownersOf(all), [all])
  // A chosen owner whose items are all gone stops filtering.
  const shownOwner = owner === null || owner === NO_OWNER || owners.some((o) => o.toLocaleLowerCase() === owner.toLocaleLowerCase()) ? owner : null
  const shown = filterItems(all, state, shownOwner, ticks.doneAs)
  // The menu offers only owners with items under Open, Done or All; the one picked stays.
  const inState = filterItems(all, state, null, ticks.doneAs)
  const menuOwners = ownersOf(inState)
  if (shownOwner && shownOwner !== NO_OWNER && !menuOwners.some((o) => o.toLocaleLowerCase() === shownOwner.toLocaleLowerCase())) menuOwners.push(shownOwner)
  const anyWithoutOwner = inState.some((i) => !ownerOf(i)) || shownOwner === NO_OWNER
  const groups = groupItems(shown, today, ticks.doneAs)
  // Picking several to delete: null while the list is the usual one.
  const [picked, setPicked] = useState<ReadonlySet<number> | null>(null)
  const sized = useRef<HTMLDivElement>(null)
  const { style: columnStyle, handle } = useColumnSizing(sized)
  const pickedItems = picked ? shown.filter((i) => picked.has(i.id)) : []

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <SidebarButton />
      </div>
      <div className={styles.scroll}>
        <div ref={sized} style={columnStyle}>
          <h1 id={TITLE_ID} className={styles.pageTitle} tabIndex={-1}>
            Action items
          </h1>
          {picked ? (
            <SelectBar
              shown={shown}
              picked={pickedItems}
              onPick={setPicked}
              onDone={(deleted) => {
                setPicked(null)
                if (deleted > 0) setAnnouncement(`${deleted} ${deleted === 1 ? 'action item' : 'action items'} deleted.`)
                focusTitle()
              }}
            />
          ) : (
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
              {(menuOwners.length > 0 || anyWithoutOwner) && (
                <div className={styles.ownerField}>
                  <label htmlFor={ownerId}>Owner</label>
                  <select
                    id={ownerId}
                    className={cx(controls.select, styles.ownerSelect)}
                    value={shownOwner ?? '*'}
                    onChange={(e) => setOwner(e.target.value === '*' ? null : e.target.value)}
                  >
                    <option value="*">Everyone</option>
                    {menuOwners.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                    {anyWithoutOwner && <option value={NO_OWNER}>No owner</option>}
                  </select>
                  {shownOwner && shownOwner !== NO_OWNER && (
                    <OwnerEdit
                      key={shownOwner}
                      owner={shownOwner}
                      items={all.filter((i) => ownerOf(i).toLocaleLowerCase() === shownOwner.toLocaleLowerCase())}
                      others={owners.filter((o) => o.toLocaleLowerCase() !== shownOwner.toLocaleLowerCase())}
                      onDone={(next, changed) => {
                        setOwner(next)
                        setAnnouncement(`${changed} ${changed === 1 ? 'action item' : 'action items'} changed.`)
                      }}
                    />
                  )}
                </div>
              )}
              {shown.length > 0 && (
                <Button size="sm" onClick={() => setPicked(new Set())}>
                  Select several
                </Button>
              )}
            </div>
          )}

          {ticks.error && (
            <p className={styles.error} role="alert">
              {ticks.error}
            </p>
          )}
          {items.isPending && <Loading label="Loading action items" />}
          {items.isError && <ErrorState title="Action items could not be loaded" error={items.error} onRetry={() => void items.refetch()} />}
          {!picked && groups.length > 0 && (
            <div className={styles.columns}>
              <span>Task</span>
              <span className={styles.columnOwner}>
                {handle('owner', 'Owner')}
                Owner
              </span>
              <span className={styles.columnDue}>
                {handle('due', 'Due')}
                Due
              </span>
              <span className={styles.columnMeeting}>
                {handle('meeting', 'Meeting')}
                Meeting
              </span>
              <span className={styles.columnDay}>Date</span>
            </div>
          )}
          {items.data && groups.length === 0 && <p className={styles.empty}>{emptyText(all, state, shownOwner)}</p>}
          {picked && (
            <ul className={styles.list} aria-label="Action items to select">
              {shown.map((item) => (
                <li key={item.id}>
                  <label className={styles.selectRow}>
                    <input
                      type="checkbox"
                      className={controls.check}
                      aria-label={`Select: ${item.task}`}
                      checked={picked.has(item.id)}
                      onChange={(e) => {
                        const next = new Set(picked)
                        if (e.target.checked) next.add(item.id)
                        else next.delete(item.id)
                        setPicked(next)
                      }}
                    />
                    <span className={styles.selectTask}>{item.task}</span>
                    {ownerOf(item) && <span className={styles.selectOwner}>{ownerOf(item)}</span>}
                  </label>
                </li>
              ))}
            </ul>
          )}
          {!picked && groups.map((group) => (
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

interface SelectBarProps {
  shown: readonly ActionItem[]
  picked: readonly ActionItem[]
  onPick: (ids: ReadonlySet<number>) => void
  /** Selecting is over; with how many were deleted. */
  onDone: (deleted: number) => void
}

function SelectBar({ shown, picked, onPick, onDone }: SelectBarProps) {
  const { remove } = useActionItemActions()
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const all = picked.length === shown.length
  const count = `${picked.length} ${picked.length === 1 ? 'action item' : 'action items'}`

  const deletePicked = async () => {
    setDeleting(true)
    setProblem(null)
    const results = await Promise.allSettled(picked.map((item) => remove.mutateAsync(item)))
    const failed = results.find((r) => r.status === 'rejected')
    const deleted = results.length - results.filter((r) => r.status === 'rejected').length
    setDeleting(false)
    setConfirming(false)
    if (failed) setProblem(`${results.length - deleted} could not be deleted: ${errorText(failed.reason)}`)
    else onDone(deleted)
  }

  return (
    <div className={styles.selectBar} role="group" aria-label="Selected action items">
      <span className={`${styles.selectCount} num`} role="status">
        {picked.length} selected
      </span>
      <Button size="sm" variant="ghost" onClick={() => onPick(all ? new Set() : new Set(shown.map((i) => i.id)))}>
        {all ? 'Select none' : 'Select all'}
      </Button>
      <Button size="sm" variant="danger" disabled={picked.length === 0} onClick={() => setConfirming(true)}>
        Delete
      </Button>
      <Button size="sm" variant="ghost" onClick={() => onDone(0)}>
        Cancel
      </Button>
      {problem && (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      )}
      <Dialog
        open={confirming}
        title={`Delete ${count}?`}
        onClose={() => setConfirming(false)}
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)} autoFocus>
              Cancel
            </Button>
            <Button variant="danger" disabled={deleting} onClick={() => void deletePicked()}>
              {deleting ? 'Deleting…' : 'Delete'}
            </Button>
          </>
        }
      >
        <p>They are removed from this page and from their meetings. This cannot be undone.</p>
      </Dialog>
    </div>
  )
}

interface OwnerEditProps {
  owner: string
  /** Every item of this owner, open and done. */
  items: readonly ActionItem[]
  others: readonly string[]
  /** With the owner to show next, null for everyone, and how many items changed. */
  onDone: (next: string | null, changed: number) => void
}

/** Renames an owner on all their items, or takes them off; "me" into a name, or a speaker label away. */
function OwnerEdit({ owner, items, others, onDone }: OwnerEditProps) {
  const { update } = useActionItemActions()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(owner)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const listId = useId()
  const fieldId = useId()
  const count = `${items.length} ${items.length === 1 ? 'action item' : 'action items'}`
  const next = name.trim()

  const apply = async (to: string | null) => {
    setSaving(true)
    setProblem(null)
    const results = await Promise.allSettled(items.map((item) => update.mutateAsync({ item, patch: { owner: to } })))
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    setSaving(false)
    if (failed[0]) {
      setProblem(`${failed.length} of ${results.length} could not be changed: ${errorText(failed[0].reason)}`)
      return
    }
    setOpen(false)
    onDone(to, results.length)
  }

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        icon="edit"
        onClick={() => {
          // A cancelled try leaves nothing behind.
          setName(owner)
          setProblem(null)
          setOpen(true)
        }}
      >
        {`Rename or remove ${owner}`}
      </Button>
      <Dialog
        open={open}
        title={`${owner} on ${count}`}
        onClose={() => setOpen(false)}
        actions={
          <>
            <Button variant="danger" disabled={saving} onClick={() => void apply(null)}>
              Remove from all
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={saving || !next || next === owner} onClick={() => void apply(next)}>
              {saving ? 'Saving…' : 'Rename'}
            </Button>
          </>
        }
      >
        <label htmlFor={fieldId}>New name</label>
        <input
          id={fieldId}
          className={controls.input}
          value={name}
          list={listId}
          maxLength={MAX_FIELD_CHARS}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && next && next !== owner && !saving) void apply(next)
          }}
        />
        <datalist id={listId}>
          {others.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
        <p>Pick another owner to merge them. Remove takes the owner off these items and keeps the items.</p>
        {problem && <p role="alert">{problem}</p>}
      </Dialog>
    </>
  )
}

function emptyText(all: readonly ActionItem[], state: StateFilter, owner: string | null): string {
  if (all.length === 0) {
    return `No action items yet. They are taken from each meeting's summary, and you can add your own on a meeting's page.`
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
