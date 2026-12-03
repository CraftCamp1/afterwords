import { meetingsRoute, parseRoute, routeHash } from './route'

const focusOf = (hash: string) => {
  const route = parseRoute(hash)
  return route.view === 'meetings' ? route.focus : undefined
}

describe('routes', () => {
  it('reads the list, a meeting and settings', () => {
    expect(parseRoute('')).toEqual(meetingsRoute(null))
    expect(parseRoute('#/meetings/12')).toEqual(meetingsRoute(12))
    expect(parseRoute('#/settings')).toEqual({ view: 'settings' })
  })

  it('keeps the search query and the hit that opened a meeting', () => {
    const route = meetingsRoute(12, 'møte "på øya"', { tab: 'transcript', line: 345 })
    const hash = routeHash(route)
    expect(hash).toBe('#/meetings/12?q=m%C3%B8te+%22p%C3%A5+%C3%B8ya%22&tab=transcript&line=345')
    expect(parseRoute(hash)).toEqual(route)
    expect(routeHash(meetingsRoute(null, 'budsjett'))).toBe('#/?q=budsjett')
    expect(parseRoute('#/?q=a%26b%3Dc')).toEqual(meetingsRoute(null, 'a&b=c'))
  })

  it('ignores a focus it cannot use', () => {
    expect(focusOf('#/meetings/3?tab=other&line=2')).toBeNull()
    expect(focusOf('#/meetings/3?tab=transcript&line=x')).toEqual({ tab: 'transcript', line: null })
    expect(focusOf('#/meetings/3?tab=notes&line=7')).toEqual({ tab: 'notes', line: null })
    expect(focusOf('#/?tab=summary')).toBeNull()
    expect(focusOf('#/meetings/3?tab=others&line=7')).toEqual({ tab: 'others', line: 7 })
    expect(focusOf('#/meetings/3?tab=combined&line=7')).toEqual({ tab: 'combined', line: null })
  })
})
