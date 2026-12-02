import { useState } from 'react'
import type { Tag } from '../../api/types'
import { Icon } from '../../components/Icon'
import { TagDot } from '../../components/TagDot'
import { dayKey } from '../../lib/dates'
import { hasDateRange, type Filters } from '../../lib/filters'
import { cx } from '../../lib/cx'
import controls from '../../styles/controls.module.css'
import styles from './ListFilters.module.css'

interface Props {
  filters: Filters
  onChange: (filters: Filters) => void
  activeTag: Tag | undefined
  /** Without it, the Go to date control is left out. */
  onJump?: (day: string) => void
}

export function ListFilters({ filters, onChange, activeTag, onJump }: Props) {
  const [showRange, setShowRange] = useState(hasDateRange(filters))
  const [jump, setJump] = useState('')
  const rangeOpen = showRange || hasDateRange(filters)

  return (
    <div className={styles.filters}>
      <div className={styles.row}>
        <button
          type="button"
          className={cx(styles.toggle, rangeOpen && styles.toggleOn)}
          aria-expanded={rangeOpen}
          aria-controls="date-range"
          onClick={() => {
            if (rangeOpen) onChange({ ...filters, from: null, to: null })
            setShowRange(!rangeOpen)
          }}
        >
          <Icon name="calendar" size={14} />
          {rangeOpen ? 'Clear dates' : 'Dates'}
        </button>
        {onJump && (
          <form
            className={styles.jump}
            onSubmit={(e) => {
              e.preventDefault()
              if (jump) onJump(jump)
            }}
          >
            <label htmlFor="jump-date" className={styles.jumpLabel}>
              Go to
            </label>
            <input
              id="jump-date"
              type="date"
              className={cx(controls.input, styles.date)}
              value={jump}
              max={dayKey(new Date())}
              onChange={(e) => {
                setJump(e.target.value)
                if (e.target.value) onJump(e.target.value)
              }}
            />
          </form>
        )}
      </div>

      {rangeOpen && (
        <div id="date-range" className={styles.row} role="group" aria-label="Date range">
          <label className={styles.rangeField}>
            <span>From</span>
            <input
              type="date"
              className={cx(controls.input, styles.date)}
              value={filters.from ?? ''}
              onChange={(e) => onChange({ ...filters, from: e.target.value || null })}
            />
          </label>
          <label className={styles.rangeField}>
            <span>To</span>
            <input
              type="date"
              className={cx(controls.input, styles.date)}
              value={filters.to ?? ''}
              onChange={(e) => onChange({ ...filters, to: e.target.value || null })}
            />
          </label>
        </div>
      )}

      {activeTag && (
        <div className={styles.row}>
          <span className={styles.chip}>
            <TagDot color={activeTag.color} />
            {activeTag.name}
            <button
              type="button"
              className={styles.chipRemove}
              aria-label={`Remove the ${activeTag.name} filter`}
              onClick={() => onChange({ ...filters, tagId: null })}
            >
              <Icon name="close" size={12} />
            </button>
          </span>
        </div>
      )}
    </div>
  )
}
