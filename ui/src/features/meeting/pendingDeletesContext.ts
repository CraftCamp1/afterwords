import { createContext, useContext, useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { deleteMeeting } from '../../api/queries'
import { PendingDeletes, type PendingDeletesState } from '../../lib/pendingDeletes'

export const PendingDeletesContext = createContext<PendingDeletes | null>(null)

export function createPendingDeletes(queryClient: QueryClient) {
  return new PendingDeletes({ remove: (id) => deleteMeeting(queryClient, id) })
}

export function usePendingDeletes(): PendingDeletes {
  const deletes = useContext(PendingDeletesContext)
  if (!deletes) throw new Error('usePendingDeletes needs the Providers')
  return deletes
}

export function usePendingDeletesState(): PendingDeletesState {
  const deletes = usePendingDeletes()
  return useSyncExternalStore(deletes.subscribe, deletes.get)
}
