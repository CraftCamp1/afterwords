import type { CodeInsight, SentFile } from '../api/types'

/** A file reference as the answer wrote it, without ./ in front or a line number after; as the service reads it. */
export function referencePath(text: string): string {
  return text
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
    .replace(/(?::\d+(?:-\d+)?|#L\d+(?:-L?\d+)?)$/, '')
}

/**
 * The sent file a piece of inline code points at, or null. Only files that were sent and that the
 * service found named in the answer count; any other path is the model's own.
 */
export function referencedFile(code: string, insight: CodeInsight): SentFile | null {
  const path = referencePath(code)
  if (!insight.referenced.includes(path)) return null
  return insight.files.find((f) => f.path === path) ?? null
}

/** What Copy path puts on the clipboard: the path and the first line sent, as for a match. */
export const sentLocation = (file: SentFile) => `${file.path}:${file.start_line}`

/** What leaves the PC, in words. */
export function codeSentText(destination: string | null): string {
  return `The summary, its topics and code snippets from the linked folders are sent to ${destination ?? "the engine's service"}. The transcript and your notes are not sent. Obvious secrets are left out by pattern, which cannot catch them all: with a cloud engine, do not link a repo that has secrets in its code.`
}

export function fileCount(n: number): string {
  return `${n} ${n === 1 ? 'file' : 'files'}`
}
