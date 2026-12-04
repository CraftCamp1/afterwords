import { useRef, type KeyboardEvent } from 'react'
import { cx } from '../lib/cx'
import styles from './Tabs.module.css'

export interface TabItem<T extends string> {
  key: T
  label: string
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

export function Tabs<T extends string>({ label, tabs, selected, onSelect, panelId }: Props<T>) {
  const list = useRef<HTMLDivElement>(null)
  const reachable = selected ?? tabs[0]?.key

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
    <div ref={list} className={styles.tabs} role="tablist" aria-label={label}>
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
          {tab.label}
          {tab.count ? (
            <span className={cx(styles.count, 'num')}>
              <span aria-hidden="true">{tab.count}</span>
              <span className="visually-hidden">, {tab.countLabel ?? tab.count}</span>
            </span>
          ) : null}
        </button>
      ))}
    </div>
  )
}
