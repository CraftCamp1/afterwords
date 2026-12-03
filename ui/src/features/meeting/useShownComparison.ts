import { useState } from 'react'
import { useComparison } from '../../api/queries'
import type { Comparison } from '../../api/types'

export const OLDER_VERSION_HINT = 'An earlier version, shown as it was saved.'

/** The version picked on the notes page, shared with the comparison view; the latest unless an older one is picked. */
export function useShownComparison(meetingId: number, latest: Comparison | null) {
  const [versionId, setVersionId] = useState<number | null>(null)
  // A new run shows its own result, not the version picked before it.
  const [seenLatest, setSeenLatest] = useState(latest?.id ?? null)
  if (seenLatest !== (latest?.id ?? null)) {
    setSeenLatest(latest?.id ?? null)
    setVersionId(null)
  }
  const olderId = latest && versionId != null && versionId !== latest.id ? versionId : null
  const older = useComparison(meetingId, olderId)
  return {
    pickedId: versionId ?? latest?.id ?? null,
    pick: setVersionId,
    older: olderId != null,
    olderQuery: older,
    shown: olderId == null ? latest : older.data,
  }
}

export type ShownComparison = ReturnType<typeof useShownComparison>
