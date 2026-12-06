import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { MarkdownView } from '../../components/Markdown'

/** The meeting as its own page for the print dialog, where "Save as PDF" is one of the printers. */
export function PrintSheet({ text, onDone }: { text: string; onDone: () => void }) {
  // StrictMode runs the effect twice; the dialog should open once.
  const asked = useRef(false)
  useEffect(() => {
    window.addEventListener('afterprint', onDone, { once: true })
    if (!asked.current) {
      asked.current = true
      window.print()
    }
    return () => window.removeEventListener('afterprint', onDone)
  }, [onDone])
  return createPortal(
    <div className="print-sheet">
      <MarkdownView text={text} />
    </div>,
    document.body,
  )
}
