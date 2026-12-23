import { useEffect, useState } from 'react'

/**
 * What was shown until a moment ago, for as long as it takes to move out; null otherwise. A swap for
 * something else, another place, or reduced motion leaves at once.
 */
export function useLeaving<T extends string>(shown: T | null, place: string, ms: number): T | null {
  const [before, setBefore] = useState({ shown, place })
  const [leaving, setLeaving] = useState<T | null>(null)
  if (before.shown !== shown || before.place !== place) {
    const moves = shown === null && before.place === place && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    setBefore({ shown, place })
    setLeaving(moves ? before.shown : null)
  }
  useEffect(() => {
    if (leaving === null) return
    const timer = window.setTimeout(() => setLeaving(null), ms)
    return () => window.clearTimeout(timer)
  }, [leaving, ms])
  return leaving
}
