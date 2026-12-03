import { useState } from 'react'
import { errorText } from '../../api/errors'
import { useActionItemActions } from '../../api/queries'
import type { ActionItem } from '../../api/types'

/**
 * Ticks that show at once. An item ticked or unticked here keeps its place until `resetKey` changes
 * (another filter), so it does not jump away from the keyboard and can be ticked back.
 */
export function useTicks(resetKey: string) {
  const { tick } = useActionItemActions()
  const [doneAs, setDoneAs] = useState<ReadonlyMap<number, boolean>>(new Map())
  const [key, setKey] = useState(resetKey)
  const [error, setError] = useState<string | null>(null)
  if (key !== resetKey) {
    setKey(resetKey)
    setDoneAs(new Map())
  }
  return {
    doneAs,
    error,
    tick: (item: ActionItem, done: boolean) => {
      if (!doneAs.has(item.id)) setDoneAs(new Map(doneAs).set(item.id, item.done))
      setError(null)
      tick.mutate({ item, done }, { onError: (e) => setError(`Not saved: ${errorText(e)}`) })
    },
  }
}
