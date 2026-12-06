import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { LogoMark } from '../../components/LogoMark'
import { MarkdownView } from '../../components/Markdown'
import { APP_NAME } from '../../lib/appName'

/** The export's first lines: "# title", then the date, length, space and tags as a list. */
function splitHead(text: string): { title: string; meta: string[]; body: string } {
  const lines = text.split('\n')
  const title = lines[0]?.startsWith('# ') ? lines[0].slice(2) : ''
  if (!title) return { title: '', meta: [], body: text }
  let at = 1
  while (lines[at] === '') at++
  const meta: string[] = []
  while (lines[at]?.startsWith('- ')) meta.push((lines[at++] ?? '').slice(2))
  return { title, meta, body: lines.slice(at).join('\n') }
}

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
  const { title, meta, body } = splitHead(text)
  return createPortal(
    <div className="print-sheet">
      <p className="print-brand">
        <LogoMark className="print-mark" />
        {APP_NAME}
      </p>
      {title && <h1 className="print-title">{title}</h1>}
      {meta.length > 0 && (
        <ul className="print-meta">
          {meta.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className="print-body">
        <MarkdownView text={body} />
      </div>
    </div>,
    document.body,
  )
}
