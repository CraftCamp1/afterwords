import { formatDateTime, formatLength } from './format'

interface Input {
  title: string
  startedAt: string
  durationMs: number | null
  notes: string
  summary: string | null
}

/** The meeting as one Markdown text, for Copy as Markdown. */
export function meetingMarkdown({ title, startedAt, durationMs, notes, summary }: Input): string {
  const meta = [formatDateTime(new Date(startedAt)), formatLength(durationMs)].filter(Boolean).join(', ')
  const parts = [`# ${title.trim()}`, meta]
  if (notes.trim()) parts.push(`## Your notes\n\n${notes.trim()}`)
  if (summary?.trim()) {
    const body = summary.trim()
    parts.push(/^#{1,6}\s/.test(body) ? body : `## Summary\n\n${body}`)
  }
  return `${parts.join('\n\n')}\n`
}
