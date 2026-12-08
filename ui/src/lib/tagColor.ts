export const PALETTE = ['#2f6fb0', '#7a4fb5', '#c2417a', '#b26a00', '#2e7d4f', '#c0392b', '#0e7c86', '#6b6f1a']

/** The tag's own colour, or one of a fixed set by its id, so tags can be told apart at a glance. */
export function tagColor(tag: { id: number; color?: string | null }): string {
  return tag.color ?? PALETTE[tag.id % PALETTE.length] ?? '#2f6fb0'
}
