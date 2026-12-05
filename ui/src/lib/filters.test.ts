import { filtersToQuery, NO_FILTERS, withoutMissingSpace, withoutMissingTag, type Filters } from './filters'

describe('filtersToQuery', () => {
  it('sends nothing without filters', () => {
    expect(filtersToQuery(NO_FILTERS)).toEqual({})
  })

  it('maps space and tag', () => {
    expect(filtersToQuery({ ...NO_FILTERS, space: 'work', tagId: 7 })).toEqual({ space: 'work', tag_id: 7 })
  })

  it('asks for archived meetings only when that filter is on', () => {
    expect(filtersToQuery({ ...NO_FILTERS, archived: true })).toEqual({ archived: 'only' })
  })
})

describe('withoutMissingTag', () => {
  it('drops a tag filter whose tag is gone and keeps the rest', () => {
    const tagged: Filters = { ...NO_FILTERS, tagId: 7 }
    expect(withoutMissingTag(tagged, [7, 8])).toBe(tagged)
    expect(withoutMissingTag(tagged, undefined)).toBe(tagged)
    expect(withoutMissingTag(tagged, [8])).toBe(NO_FILTERS)
    expect(withoutMissingTag({ ...tagged, space: 'work' }, [])).toEqual({ ...NO_FILTERS, space: 'work' })
    expect(withoutMissingTag({ ...tagged, archived: true }, [])).toEqual({ ...NO_FILTERS, archived: true })
  })
})

describe('withoutMissingSpace', () => {
  it('shows every space again when the chosen one is gone', () => {
    const side: Filters = { ...NO_FILTERS, space: 'side', tagId: 7 }
    expect(withoutMissingSpace(side, ['work', 'side'])).toBe(side)
    expect(withoutMissingSpace(side, undefined)).toBe(side)
    expect(withoutMissingSpace(side, ['work'])).toEqual({ ...side, space: 'all' })
    expect(withoutMissingSpace(NO_FILTERS, [])).toBe(NO_FILTERS)
  })
})
