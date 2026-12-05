import { useMemo } from 'react'
import { useSpaces } from '../api/queries'
import type { Space } from '../api/types'

export interface SpaceChoices {
  /** Empty until the spaces are loaded. */
  options: { value: Space; label: string }[]
  /** Where a new meeting goes unless another space is chosen; null until loaded. */
  defaultKey: Space | null
  /** The space's name, or an empty string for one that is not known (yet). */
  nameOf: (key: Space) => string
}

export function useSpaceChoices(): SpaceChoices {
  const { data } = useSpaces()
  return useMemo(() => {
    const spaces = data ?? []
    return {
      options: spaces.map((s) => ({ value: s.key, label: s.name })),
      defaultKey: spaces.find((s) => s.is_default)?.key ?? null,
      nameOf: (key) => spaces.find((s) => s.key === key)?.name ?? '',
    }
  }, [data])
}
