import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { cx } from '../lib/cx'
import styles from './Floating.module.css'
import { useOutsideClose } from './useOutsideClose'

interface Props {
  label: string
  /** The element the popover belongs to; a click inside it does not close the popover. */
  anchor: RefObject<HTMLElement | null>
  /** Gets focus back when Escape closes the popover. */
  trigger: RefObject<HTMLElement | null>
  onClose: () => void
  align?: 'start' | 'end'
  className?: string
  children: ReactNode
}

/** A small non-modal dialog under its trigger. Focus starts on the element marked data-autofocus. */
export function Popover({ label, anchor, trigger, onClose, align = 'start', className, children }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  useOutsideClose(true, anchor, () => {
    // A field removed while it has the focus never says it was left, so what was typed would be lost.
    const field = document.activeElement
    if (field instanceof HTMLElement && ref.current?.contains(field)) field.blur()
    onClose()
  })

  useEffect(() => {
    const first =
      ref.current?.querySelector<HTMLElement>('[data-autofocus]') ??
      ref.current?.querySelector<HTMLElement>('input, button, textarea, select')
    first?.focus()
  }, [])

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      className={cx(styles.surface, align === 'end' && styles.end, className)}
      onKeyDown={(event) => {
        // A confirm dialog opened from inside closes on its own Escape, not the popover too.
        const inner = (event.target as Element).closest('dialog')
        if (event.key === 'Escape' && !(inner && ref.current?.contains(inner))) {
          event.preventDefault()
          event.stopPropagation()
          onClose()
          trigger.current?.focus()
        }
      }}
    >
      {children}
    </div>
  )
}
