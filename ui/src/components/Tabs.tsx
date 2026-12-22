import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { cx } from '../lib/cx'
import { Icon } from './Icon'
import styles from './Tabs.module.css'

export interface TabItem<T extends string> {
  key: T
  label: string
  /** Shown instead of the label where the row is too narrow for all the names. */
  short?: string
  /** A small number after the name; left out at zero. */
  count?: number
  /** What the number counts, for screen readers, such as "3 left to choose". */
  countLabel?: string
  id?: string
}

interface Props<T extends string> {
  label: string
  tabs: readonly TabItem<T>[]
  /** Null when what is shown belongs to none of the tabs. */
  selected: T | null
  onSelect: (key: T) => void
  panelId: string
}

// Room for the fade at the row's edge.
const EDGE = 40

export function Tabs<T extends string>({ label, tabs, selected, onSelect, panelId }: Props<T>) {
  const list = useRef<HTMLDivElement>(null)
  const reachable = selected ?? tabs[0]?.key
  // Which way the row has more tabs than it shows, for the arrows a mouse can scroll with.
  const [more, setMore] = useState({ left: false, right: false })

  // A number that arrives later widens its tab.
  const widths = tabs.map((tab) => `${tab.key}:${String(tab.count ?? 0)}`).join()
  // In a row too narrow for all the names, the chosen one is brought into view.
  useEffect(() => {
    const row = list.current
    const tab = row?.querySelector('[aria-selected="true"]')
    if (!row || !tab) return
    // Only the row scrolls: scrollIntoView could also move the page around it.
    const [inner, outer] = [tab.getBoundingClientRect(), row.getBoundingClientRect()]
    if (inner.left < outer.left) row.scrollLeft -= outer.left - inner.left + EDGE
    else if (inner.right > outer.right) row.scrollLeft += inner.right - outer.right + EDGE
  }, [selected, widths])

  useEffect(() => {
    const row = list.current
    if (!row) return
    const measure = () => {
      const left = row.scrollLeft > 1
      const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 1
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }))
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(row)
    row.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer?.disconnect()
      row.removeEventListener('scroll', measure)
    }
  }, [widths])

  const scrollBy = (direction: 1 | -1) => {
    const row = list.current
    if (row) row.scrollBy({ left: direction * row.clientWidth * 0.7, behavior: 'smooth' })
  }

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = tabs.length - 1
    const next =
      event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null
    const tab = next == null ? undefined : tabs[next]
    if (!tab) return
    event.preventDefault()
    onSelect(tab.key)
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next ?? 0]?.focus()
  }

  return (
    <div className={styles.fit} data-tabs>
      <div ref={list} className={cx(styles.tabs, more.left && styles.moreLeft, more.right && styles.moreRight)} role="tablist" aria-label={label}>
        {tabs.map((tab, index) => (
          <button
            key={tab.key}
            id={tab.id}
            type="button"
            role="tab"
            className={cx(styles.tab, tab.key === selected && styles.selected)}
            aria-selected={tab.key === selected}
            aria-controls={panelId}
            tabIndex={tab.key === reachable ? 0 : -1}
            onClick={() => onSelect(tab.key)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {tab.short ? (
              <>
                <span className={styles.long}>{tab.label}</span>
                <span className={styles.short} aria-hidden="true">
                  {tab.short}
                </span>
              </>
            ) : (
              tab.label
            )}
            {tab.count ? (
              <span className={cx(styles.count, 'num')}>
                <span aria-hidden="true">{tab.count}</span>
                <span className="visually-hidden">, {tab.countLabel ?? tab.count}</span>
              </span>
            ) : null}
          </button>
        ))}
      </div>
      {/* Keyboard users move with the arrow keys; these are for the mouse. */}
      {more.left && (
        <button
          type="button"
          className={cx(styles.arrow, styles.arrowLeft)}
          tabIndex={-1}
          aria-hidden="true"
          // Keeps focus where it was: a hidden button must not take it.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => scrollBy(-1)}
        >
          <Icon name="chevron" size={14} />
        </button>
      )}
      {more.right && (
        <button
          type="button"
          className={cx(styles.arrow, styles.arrowRight)}
          tabIndex={-1}
          aria-hidden="true"
          // Keeps focus where it was: a hidden button must not take it.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => scrollBy(1)}
        >
          <Icon name="chevron" size={14} />
        </button>
      )}
    </div>
  )
}
