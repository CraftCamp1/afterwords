export type Route = { view: 'meetings'; meetingId: number | null } | { view: 'settings' }

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '')
  if (path === 'settings') return { view: 'settings' }
  const match = /^meetings\/(\d+)$/.exec(path)
  return { view: 'meetings', meetingId: match ? Number(match[1]) : null }
}

export function routeHash(route: Route): string {
  if (route.view === 'settings') return '#/settings'
  return route.meetingId == null ? '#/' : `#/meetings/${route.meetingId}`
}
