import { PALETTE } from './tagColor'

// Not the first blue, which is too close to the accent that marks your own notes.
const COLOURS = PALETTE.slice(1)

/** A fixed colour per name, so a person has the same one wherever they are shown. */
export function personColor(name: string): string {
  let hash = 0
  for (const char of name.trim().toLowerCase()) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
  return COLOURS[hash % COLOURS.length] ?? '#7a4fb5'
}
