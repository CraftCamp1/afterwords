import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { CombinedDraftsContext, createCombinedDrafts, type CombinedDrafts } from '../features/meeting/combinedDraftsContext'
import { createNoteDrafts, NoteDraftsContext } from '../features/meeting/noteDraftsContext'
import { createPendingDeletes, PendingDeletesContext } from '../features/meeting/pendingDeletesContext'
import type { NoteDrafts } from '../lib/noteDrafts'
import type { PendingDeletes } from '../lib/pendingDeletes'
import { isRestoring } from '../shell/shell'
import { createQueryClient } from './queryClient'

declare global {
  interface Window {
    /** Called by the desktop shell before it closes the window: true when the notes and combined drafts are saved. Also sends deletes still waiting for Undo. */
    meetingNotes?: { flushNotes: () => Promise<boolean> }
  }
}

export function Providers({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const [queryClient] = useState(() => client ?? createQueryClient())
  const [drafts] = useState(() => createNoteDrafts(queryClient))
  const [combined] = useState(() => createCombinedDrafts(queryClient))
  const [deletes] = useState(() => createPendingDeletes(queryClient))
  useSaveOnLeave(drafts, combined, deletes)
  return (
    <QueryClientProvider client={queryClient}>
      <NoteDraftsContext value={drafts}>
        <CombinedDraftsContext value={combined}>
          <PendingDeletesContext value={deletes}>{children}</PendingDeletesContext>
        </CombinedDraftsContext>
      </NoteDraftsContext>
    </QueryClientProvider>
  )
}

function useSaveOnLeave(drafts: NoteDrafts, combined: CombinedDrafts, deletes: PendingDeletes) {
  useEffect(() => {
    const flush = () => {
      void drafts.flushAll()
      void combined.flushAll()
    }
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    const onPageHide = () => {
      flush()
      void deletes.flushAll()
    }
    const warn = (event: BeforeUnloadEvent) => {
      if (!isRestoring() && (drafts.hasPending() || combined.hasPending())) event.preventDefault()
    }
    window.meetingNotes = {
      flushNotes: async () => {
        // A failed delete leaves the meeting on disk, which loses nothing; only unsaved text may stop the close.
        const [notes, combinedSaved] = await Promise.all([drafts.flushAll(), combined.flushAll(), deletes.flushAll()])
        return notes && combinedSaved
      },
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('beforeunload', warn)
    return () => {
      delete window.meetingNotes
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('beforeunload', warn)
    }
  }, [drafts, combined, deletes])
}
