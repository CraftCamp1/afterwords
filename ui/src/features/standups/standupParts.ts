import type { StandupPart, StandupUpdate } from '../../api/types'

export const PART_WORDS: Record<StandupPart, string> = { done: 'Done', next: 'Next', blocker: 'Blocker' }

export const updateKey = (u: StandupUpdate) => `${u.person}\u0000${u.part}\u0000${u.text}`

/** Updates by person, in the order each person first appears. */
export function byPerson<T extends { person: string }>(updates: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>()
  for (const u of updates) {
    const group = groups.get(u.person)
    if (group) group.push(u)
    else groups.set(u.person, [u])
  }
  return [...groups]
}
