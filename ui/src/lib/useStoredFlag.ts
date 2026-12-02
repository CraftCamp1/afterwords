import { useState } from 'react'

function storage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/** A yes/no choice remembered on this PC; without storage it lasts for the session. */
export function useStoredFlag(key: string, initial: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => {
    try {
      const stored = storage()?.getItem(key)
      return stored === null || stored === undefined ? initial : stored === 'true'
    } catch {
      return initial
    }
  })
  const set = (next: boolean) => {
    setValue(next)
    try {
      storage()?.setItem(key, String(next))
    } catch {
      // Kept for this session only.
    }
  }
  return [value, set]
}
