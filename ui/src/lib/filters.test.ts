import { filtersToQuery, NO_FILTERS, withoutMissingTag, type Filters } from './filters'

describe('filtersToQuery', () => {
  it('sends nothing without filters', () => {
    expect(filtersToQuery(NO_FILTERS)).toEqual({})
  })

  it('maps the tag', () => {
    expect(filtersToQuery({ ...NO_FILTERS, tagId: 7 })).toEqual({ tag_id: 7 })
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
    expect(withoutMissingTag({ ...tagged, archived: true }, [])).toEqual({ ...NO_FILTERS, archived: true })
  })
})
