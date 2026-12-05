import { meetingsRoute, parseRoute, routeHash } from './route'

const focusOf = (hash: string) => {
  const route = parseRoute(hash)
  return route.view === 'meetings' ? route.focus : undefined
}

describe('routes', () => {
  it('reads the list, a meeting, action items and settings', () => {
    expect(parseRoute('')).toEqual(meetingsRoute(null))
    expect(parseRoute('#/meetings/12')).toEqual(meetingsRoute(12))
    expect(parseRoute('#/settings')).toEqual({ view: 'settings', section: 'engines' })
    expect(parseRoute('#/settings/backup')).toEqual({ view: 'settings', section: 'backup' })
    expect(parseRoute('#/settings/nothing')).toEqual({ view: 'settings', section: 'engines' })
    expect(parseRoute('#/action-items')).toEqual({ view: 'action-items' })
    expect(routeHash({ view: 'action-items' })).toBe('#/action-items')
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

  it('keeps the comparison view and the transcript line opened from it', () => {
    expect(routeHash(meetingsRoute(10, '', { tab: 'comparison', line: null }))).toBe('#/meetings/10?tab=comparison')
    expect(focusOf('#/meetings/10?tab=comparison')).toEqual({ tab: 'comparison', line: null })
    expect(focusOf('#/meetings/10?tab=comparison&line=4')).toEqual({ tab: 'comparison', line: 4 })
    expect(focusOf('#/?tab=comparison')).toBeNull()
  })

  it('keeps the ask view and the transcript line opened from it', () => {
    expect(routeHash(meetingsRoute(1, '', { tab: 'ask', line: 7 }))).toBe('#/meetings/1?tab=ask&line=7')
    expect(focusOf('#/meetings/1?tab=ask')).toEqual({ tab: 'ask', line: null })
  })
})
