import { filtersToQuery, NO_FILTERS, withoutMissingTag, type Filters } from './filters'

describe('filtersToQuery', () => {
  it('sends nothing without filters', () => {
    expect(filtersToQuery(NO_FILTERS)).toEqual({})
  })

  it('maps space and tag', () => {
    expect(filtersToQuery({ ...NO_FILTERS, space: 'work', tagId: 7 })).toEqual({ space: 'work', tag_id: 7 })
  })

  it('sends the inclusive range as local day starts, with `to` on the next day', () => {
    expect(filtersToQuery({ ...NO_FILTERS, from: '2026-03-02', to: '2026-03-06' })).toEqual({
      from: '2026-03-02T00:00:00+01:00',
      to: '2026-03-07T00:00:00+01:00',
    })
  })

  it('uses the right offset on each side of a daylight saving change', () => {
    expect(filtersToQuery({ ...NO_FILTERS, from: '2026-10-24', to: '2026-10-25' })).toEqual({
      from: '2026-10-24T00:00:00+02:00',
      to: '2026-10-26T00:00:00+01:00',
    })
  })

  it('allows an open-ended range', () => {
    expect(filtersToQuery({ ...NO_FILTERS, from: '2026-03-02' })).toEqual({ from: '2026-03-02T00:00:00+01:00' })
    expect(filtersToQuery({ ...NO_FILTERS, to: '2026-03-02' })).toEqual({ to: '2026-03-03T00:00:00+01:00' })
  })

  it('turns a reversed range the right way round', () => {
    expect(filtersToQuery({ ...NO_FILTERS, from: '2026-03-06', to: '2026-03-02' })).toEqual({
      from: '2026-03-02T00:00:00+01:00',
      to: '2026-03-07T00:00:00+01:00',
    })
  })

  it('ignores a day that is not valid', () => {
    expect(filtersToQuery({ ...NO_FILTERS, from: '2026-02-31' })).toEqual({})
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
