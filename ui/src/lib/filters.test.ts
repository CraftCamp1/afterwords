import { filtersToQuery, NO_FILTERS, withoutMissingTag, type Filters } from './filters'

describe('filtersToQuery', () => {
  it('sends nothing without filters', () => {
    expect(filtersToQuery(NO_FILTERS)).toEqual({})
  })

  it('maps space and tag', () => {
    expect(filtersToQuery({ ...NO_FILTERS, space: 'work', tagId: 7 })).toEqual({ space: 'work', tag_id: 7 })
  })
})

describe('withoutMissingTag', () => {
  it('drops a tag filter whose tag is gone and keeps the rest', () => {
    const tagged: Filters = { ...NO_FILTERS, tagId: 7 }
    expect(withoutMissingTag(tagged, [7, 8])).toBe(tagged)
    expect(withoutMissingTag(tagged, undefined)).toBe(tagged)
    expect(withoutMissingTag(tagged, [8])).toBe(NO_FILTERS)
    expect(withoutMissingTag({ ...tagged, space: 'work' }, [])).toEqual({ ...NO_FILTERS, space: 'work' })
  })
})
