/** A local calendar day as YYYY-MM-DD. */
export type DayKey = string

const pad = (n: number, width = 2) => String(n).padStart(width, '0')

export function dayKey(date: Date): DayKey {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Local midnight of the day; null for anything that is not a real date. */
export function parseDayKey(key: DayKey): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!match) return null
  const [, y, m, d] = match.map(Number) as [number, number, number, number]
  const date = new Date(y, m - 1, d)
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null
}

export function addDays(key: DayKey, days: number): DayKey {
  const date = parseDayKey(key)
  if (!date) throw new Error(`not a day: ${key}`)
  return dayKey(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days))
}

/** Local time with its UTC offset, e.g. 2026-03-29T00:00:00+01:00, as the API wants for filters and edits. */
export function toOffsetIso(date: Date): string {
  const offset = -date.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const abs = Math.abs(offset)
  return (
    `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  )
}

export function dayStartIso(key: DayKey): string {
  const date = parseDayKey(key)
  if (!date) throw new Error(`not a day: ${key}`)
  return toOffsetIso(date)
}

/** Value for <input type="datetime-local">. */
export function toLocalInputValue(date: Date): string {
  return `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function fromLocalInputValue(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null
  const [, y, mo, d, h, mi] = match.map(Number) as [number, number, number, number, number, number]
  const date = new Date(y, mo - 1, d, h, mi)
  return Number.isNaN(date.getTime()) ? null : date
}

export interface DayGroup<T> {
  key: DayKey
  items: T[]
}

/** Groups items by local day, keeping their order (the API sends newest first). */
export function groupByDay<T>(items: readonly T[], dateOf: (item: T) => Date): DayGroup<T>[] {
  const groups: DayGroup<T>[] = []
  for (const item of items) {
    const key = dayKey(dateOf(item))
    const last = groups.at(-1)
    if (last?.key === key) last.items.push(item)
    else {
      const earlier = groups.find((g) => g.key === key)
      if (earlier) earlier.items.push(item)
      else groups.push({ key, items: [item] })
    }
  }
  return groups
}

export function dayLabel(key: DayKey, now: Date, locale?: string): string {
  const date = parseDayKey(key)
  if (!date) return key
  const today = dayKey(now)
  if (key === today) return 'Today'
  if (key === addDays(today, -1)) return 'Yesterday'
  const options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }
  if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric'
  return new Intl.DateTimeFormat(locale, options).format(date)
}

/** The day group to scroll to: the target day, or the nearest earlier day that has meetings. */
export function findJumpTarget(keysNewestFirst: readonly DayKey[], target: DayKey): DayKey | null {
  for (const key of keysNewestFirst) {
    if (key <= target) return key
  }
  return keysNewestFirst.at(-1) ?? null
}
