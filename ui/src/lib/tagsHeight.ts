export const TAGS_HEIGHT_KEY = 'meetingnotes.tagsHeight'

/** Only the heading, as when the tags are folded away. */
export const TAGS_MIN = 30
/** The heading and one tag; the least height tags are opened at. */
export const TAGS_OPEN_MIN = 62
/** The meeting list keeps at least this much, about three meetings. */
export const LIST_MIN = 120
/** Asks for the height that fits the tags. */
export const TAGS_AUTO = 0

const FOLD_BELOW = 45

export function readTagsHeight(storage: Pick<Storage, 'getItem'> | undefined): number {
  try {
    const value = Number(storage?.getItem(TAGS_HEIGHT_KEY))
    return Number.isFinite(value) && value >= TAGS_OPEN_MIN ? Math.round(value) : TAGS_AUTO
  } catch {
    return TAGS_AUTO
  }
}

export function writeTagsHeight(storage: Pick<Storage, 'setItem'> | undefined, height: number) {
  try {
    storage?.setItem(TAGS_HEIGHT_KEY, String(height))
  } catch {
    // Storage can be unavailable; the height then lasts for this session only.
  }
}

/** How tall the tags may be dragged, from the heights the two parts have now. */
export function tagsMax(tags: number, list: number): number {
  return Math.max(tags, TAGS_MIN, Math.round(tags + list - LIST_MIN))
}

/** Where a drag to this height ends: folded away near the heading, otherwise open with room for a tag. */
export function settleTags(height: number): { folded: boolean; height: number } {
  return height < FOLD_BELOW ? { folded: true, height: TAGS_MIN } : { folded: false, height: Math.max(height, TAGS_OPEN_MIN) }
}
