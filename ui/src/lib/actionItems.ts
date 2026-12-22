import type { ActionItem, LineRange, Speaker } from '../api/types'
import { nameOf, speakersInOrder } from './speakers'

export type DueGroup = 'overdue' | 'week' | 'later' | 'none'
export type StateFilter = 'open' | 'done' | 'all'

export const GROUP_TITLES: Record<DueGroup | 'done', string> = {
  overdue: 'Overdue',
  week: 'This week',
  later: 'Later',
  none: 'No date',
  done: 'Done',
}

/** "No owner" in the owner filter; an owner can never be empty, so it cannot clash. */
export const NO_OWNER = ''

const pad = (n: number) => String(n).padStart(2, '0')

/** A local day as YYYY-MM-DD, the form due dates come in. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** The Sunday that ends today's week (weeks start on Monday). */
function weekEnd(today: Date): string {
  const end = new Date(today)
  end.setDate(today.getDate() + ((7 - today.getDay()) % 7))
  return dayKey(end)
}

/** The day a person chose or that was said as a date; a day worked out from "Friday" does not count. */
export function setDate(item: ActionItem): string | null {
  return item.due_approximate ? null : (item.due_date ?? null)
}

/** What was said about when, for an item without a set day. */
export function dueHint(item: ActionItem): string | null {
  const said = item.due_text?.trim()
  return said && !setDate(item) ? said : null
}

export function dueGroup(item: ActionItem, today: Date): DueGroup {
  const date = setDate(item)
  if (!date) return 'none'
  const now = dayKey(today)
  if (date < now) return 'overdue'
  return date <= weekEnd(today) ? 'week' : 'later'
}

export function isOverdue(item: ActionItem, today: Date): boolean {
  return !item.done && dueGroup(item, today) === 'overdue'
}

const byDue = (a: ActionItem, b: ActionItem) =>
  (setDate(a) ?? '').localeCompare(setDate(b) ?? '') ||
  b.meeting_started_at.localeCompare(a.meeting_started_at) ||
  a.position - b.position

export interface Group {
  key: DueGroup | 'done'
  items: ActionItem[]
}

/**
 * Open items by due, then done ones, latest ticked first; empty groups are left out. `doneAs` holds
 * items ticked or unticked while the list is open, so they stay where they were until it is left.
 */
export function groupItems(items: readonly ActionItem[], today: Date, doneAs: ReadonlyMap<number, boolean> = new Map()): Group[] {
  const open: Record<DueGroup, ActionItem[]> = { overdue: [], week: [], later: [], none: [] }
  const done: ActionItem[] = []
  for (const item of items) {
    if (doneAs.get(item.id) ?? item.done) done.push(item)
    else open[dueGroup(item, today)].push(item)
  }
  const groups: Group[] = (['overdue', 'week', 'later', 'none'] as const).map((key) => ({ key, items: open[key].sort(byDue) }))
  done.sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? '') || byDue(a, b))
  groups.push({ key: 'done', items: done })
  return groups.filter((g) => g.items.length > 0)
}

export function filterItems(
  items: readonly ActionItem[],
  state: StateFilter,
  owner: string | null,
  doneAs: ReadonlyMap<number, boolean> = new Map(),
): ActionItem[] {
  return items.filter((item) => {
    const done = doneAs.get(item.id) ?? item.done
    if (state === 'open' && done) return false
    if (state === 'done' && !done) return false
    if (owner === null) return true
    return owner === NO_OWNER ? !ownerOf(item) : ownerKey(ownerOf(item)) === ownerKey(owner)
  })
}

const UNCLEAR = /[(?/]|\b(?:trolig|kanskje|muligens|antagelig|usikker|uklart|foresl\S*|probably|maybe|possibly|likely|unclear|unsure|suggested|tbd|ikke|not|eller|or)\b/i

const LABEL = /^(?:me|meg|jeg|i|others|andre|speaker \d+)$/i
const NAME = /^\p{Lu}[\p{L}.-]*(?: \p{Lu}[\p{L}.-]*){0,2}$/u

/**
 * The item's owner as a name alone. What a summary wrote counts only when it looks like a name, so
 * "Kari took the lead" is no owner; what a person typed, or named a participant, is kept as it is.
 */
export const ownerOf = (item: Pick<ActionItem, 'owner' | 'edited' | 'source'> & Partial<Pick<ActionItem, 'owner_is_participant'>>) => {
  const name = item.owner?.trim() ?? ''
  if (item.edited || item.source === 'manual' || item.owner_is_participant) return name
  return LABEL.test(name) || (NAME.test(name) && !UNCLEAR.test(name)) ? name : ''
}

const ownerKey = (owner: string) => owner.trim().toLocaleLowerCase()

/** The owners named on the items, once each whatever the case, sorted. */
export function ownersOf(items: readonly ActionItem[]): string[] {
  const found = new Map<string, string>()
  for (const item of items) {
    const name = ownerOf(item)
    if (name && !found.has(ownerKey(name))) found.set(ownerKey(name), name)
  }
  return [...found.values()].sort((a, b) => a.localeCompare(b))
}

/** Who an item of a meeting can be given to: everyone in the meeting, then others who have items in it. */
export function peopleToPick(speakers: readonly Speaker[], items: readonly ActionItem[]): string[] {
  const names = speakersInOrder(speakers.filter((s) => s.label !== 'others')).map(nameOf)
  const known = new Set(names.map(ownerKey))
  return [...names, ...ownersOf(items).filter((name) => !known.has(ownerKey(name)))]
}

export function openCount(items: readonly ActionItem[] | undefined): number {
  return items?.filter((i) => !i.done).length ?? 0
}

export function formatDay(day: string, locale?: string): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(y ?? 0, (m ?? 1) - 1, d ?? 1))
}

const inRanges = (i: number, ranges: readonly LineRange[]) => ranges.some((r) => i >= r.start && i < r.end)

/** The summary without the lines its action items stand in for. */
export function withoutLines(markdown: string, ranges: readonly LineRange[] | undefined): string {
  if (!ranges || ranges.length === 0) return markdown
  return markdown
    .split(/\r?\n/)
    .filter((_, i) => !inRanges(i, ranges))
    .join('\n')
}

/** The lines withoutLines leaves out. */
export function linesIn(markdown: string, ranges: readonly LineRange[] | undefined): string {
  if (!ranges || ranges.length === 0) return ''
  return markdown
    .split(/\r?\n/)
    .filter((_, i) => inRanges(i, ranges))
    .join('\n')
}
