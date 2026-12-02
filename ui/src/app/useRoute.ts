import { useCallback, useSyncExternalStore } from 'react'
import { parseRoute, routeHash, type Route } from './route'

const subscribe = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

/** `replace` changes the address without a new history entry, as for each letter typed in search. */
export function useRoute(): [Route, (route: Route, options?: { replace?: boolean }) => void] {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  const navigate = useCallback((route: Route, options?: { replace?: boolean }) => {
    const next = routeHash(route)
    if (next === window.location.hash || (next === '#/' && window.location.hash === '')) return
    if (options?.replace) {
      window.history.replaceState(window.history.state, '', next)
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    } else {
      window.location.hash = next
    }
  }, [])
  return [parseRoute(hash), navigate]
}
