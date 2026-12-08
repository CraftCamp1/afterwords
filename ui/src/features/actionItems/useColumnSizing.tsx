import { useState, type CSSProperties, type RefObject } from 'react'
import { ResizeHandle } from '../../components/ResizeHandle'
import { COLUMN_DEFAULTS, COLUMN_MAX, COLUMN_MIN, readColumnWidths, writeColumnWidths, type Column } from '../../lib/columnWidths'
import styles from './ActionItems.module.css'

/** Column widths shared by the action items page and a meeting's block, kept between visits; sized holds the columns. */
export function useColumnSizing(sized: RefObject<HTMLElement | null>) {
  const [widths, setWidths] = useState(() => readColumnWidths(window.localStorage))
  const style = {
    '--col-owner': `${widths.owner}px`,
    '--col-due': `${widths.due}px`,
    '--col-meeting': `${widths.meeting}px`,
  } as CSSProperties
  const handle = (column: Column, name: string) => (
    <ResizeHandle
      label={`Width of the ${name} column`}
      growsTo="left"
      value={widths[column]}
      min={COLUMN_MIN}
      max={COLUMN_MAX}
      initial={COLUMN_DEFAULTS[column]}
      className={styles.columnHandle}
      onPreview={(width) => sized.current?.style.setProperty(`--col-${column}`, `${width}px`)}
      onCommit={(width) => {
        const next = { ...widths, [column]: width }
        setWidths(next)
        writeColumnWidths(window.localStorage, next)
      }}
    />
  )
  return { style, handle }
}
