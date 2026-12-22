import { LIST_MIN, readTagsHeight, settleTags, TAGS_AUTO, TAGS_MIN, TAGS_OPEN_MIN, tagsMax } from './tagsHeight'

const stored = (value: string | null) => ({ getItem: () => value })

describe('the height of the tags', () => {
  it('is read back, and anything unusable means the height that fits', () => {
    expect(readTagsHeight(stored('140'))).toBe(140)
    for (const bad of [null, '', 'tall', '-3', '10', 'Infinity']) expect(readTagsHeight(stored(bad))).toBe(TAGS_AUTO)
    expect(readTagsHeight(undefined)).toBe(TAGS_AUTO)
  })

  it('leaves the meetings their least height, and never asks the tags to shrink', () => {
    expect(tagsMax(100, 300)).toBe(400 - LIST_MIN)
    expect(tagsMax(100, 40)).toBe(100)
  })

  it('folds near the heading and otherwise opens with room for a tag', () => {
    expect(settleTags(30)).toEqual({ folded: true, height: TAGS_MIN })
    expect(settleTags(50)).toEqual({ folded: false, height: TAGS_OPEN_MIN })
    expect(settleTags(200)).toEqual({ folded: false, height: 200 })
  })
})
