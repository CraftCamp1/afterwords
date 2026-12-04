export interface Line {
  id: number
  start_ms: number
  end_ms: number
  text: string
  speaker: string | null
}

export interface Paragraph {
  speaker: string | null
  start_ms: number
  lines: Line[]
}

// The same rule as format_transcript in the service's core/merge.py.
const JOIN_GAP_MS = 2000
const MAX_CHARS = 600

export function paragraphs(lines: readonly Line[]): Paragraph[] {
  const out: Paragraph[] = []
  let chars = 0
  let end = 0
  for (const line of lines) {
    const last = out.at(-1)
    const joins =
      last?.speaker === line.speaker && line.start_ms - end < JOIN_GAP_MS && chars + 1 + line.text.length <= MAX_CHARS
    if (last && joins) {
      last.lines.push(line)
      chars += 1 + line.text.length
      end = Math.max(end, line.end_ms)
    } else {
      out.push({ speaker: line.speaker, start_ms: line.start_ms, lines: [line] })
      chars = line.text.length
      end = line.end_ms
    }
  }
  return out
}
