import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { cx } from '../lib/cx'
import styles from './ResizeHandle.module.css'

const STEP = 16
const BIG_STEP = 48

interface Props {
  label: string
  /** Which way the divider moves to make the pane larger. */
  growsTo: 'left' | 'right' | 'up'
  value: number
  min: number
  max: number
  initial: number
  className?: string
  onPreview: (width: number) => void
  onCommit: (width: number) => void
  /** After a drag ended, whether it was kept or not. */
  onStop?: () => void
}

interface Drag {
  pointerId: number
  start: number
  startWidth: number
  width: number
  frame: number
}

/** A divider that resizes the pane beside or under it, by pointer or keyboard. */
export function ResizeHandle({ label, growsTo, value, min, max, initial, className, onPreview, onCommit, onStop }: Props) {
  const drag = useRef<Drag | null>(null)
  const [dragging, setDragging] = useState(false)
  const clamp = (width: number) => Math.round(Math.min(Math.max(width, min), max))
  const sign = growsTo === 'right' ? 1 : -1
  const rows = growsTo === 'up'
  const place = (event: PointerEvent) => (rows ? event.clientY : event.clientX)

  const stop = (commit: boolean) => {
    const current = drag.current
    if (!current) return
    drag.current = null
    cancelAnimationFrame(current.frame)
    document.documentElement.removeAttribute('data-resizing')
    setDragging(false)
    // A click without a move keeps the stored width, which may be wider than the window allows now.
    if (commit && current.width !== current.startWidth) {
      onPreview(current.width)
      onCommit(current.width)
    } else {
      onPreview(current.startWidth)
    }
    onStop?.()
  }

  useEffect(
    () => () => {
      if (!drag.current) return
      cancelAnimationFrame(drag.current.frame)
      document.documentElement.removeAttribute('data-resizing')
    },
    [],
  )

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || drag.current) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, start: place(event), startWidth: value, width: value, frame: 0 }
    document.documentElement.setAttribute('data-resizing', rows ? 'rows' : '')
    setDragging(true)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (current?.pointerId !== event.pointerId) return
    current.width = clamp(current.startWidth + sign * (place(event) - current.start))
    if (current.frame) return
    current.frame = requestAnimationFrame(() => {
      current.frame = 0
      onPreview(current.width)
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const step = event.shiftKey ? BIG_STEP : STEP
    let next: number
    if (event.key === (rows ? 'ArrowUp' : 'ArrowLeft')) next = value - sign * step
    else if (event.key === (rows ? 'ArrowDown' : 'ArrowRight')) next = value + sign * step
    else if (event.key === 'Home') next = min
    else if (event.key === 'End') next = max
    else if (event.key === 'Enter') next = initial
    else return
    event.preventDefault()
    // The default itself is kept, so it comes back whole when the window grows.
    onCommit(event.key === 'Enter' ? initial : clamp(next))
  }

  return (
    <div
      role="separator"
      aria-orientation={rows ? 'horizontal' : 'vertical'}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className={cx(styles.handle, rows && styles.rows, className)}
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => {
        if (drag.current?.pointerId === event.pointerId) stop(true)
      }}
      onPointerCancel={() => stop(false)}
      onLostPointerCapture={() => stop(true)}
      onDoubleClick={() => onCommit(initial)}
      onKeyDown={onKeyDown}
    />
  )
}
