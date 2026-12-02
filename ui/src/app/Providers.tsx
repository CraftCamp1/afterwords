import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { createNoteDrafts, NoteDraftsContext } from '../features/meeting/noteDraftsContext'
import type { NoteDrafts } from '../lib/noteDrafts'
import { createQueryClient } from './queryClient'

declare global {
  interface Window {
    /** Called by the desktop shell before it closes the window. */
    meetingNotes?: { flushNotes: () => Promise<boolean> }
  }
}

export function Providers({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const [queryClient] = useState(() => client ?? createQueryClient())
  const [drafts] = useState(() => createNoteDrafts(queryClient))
  useSaveNotesOnLeave(drafts)
  return (
    <QueryClientProvider client={queryClient}>
      <NoteDraftsContext value={drafts}>{children}</NoteDraftsContext>
    </QueryClientProvider>
  )
}

function useSaveNotesOnLeave(drafts: NoteDrafts) {
  useEffect(() => {
    const flush = () => void drafts.flushAll()
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    const warn = (event: BeforeUnloadEvent) => {
      if (drafts.hasPending()) event.preventDefault()
    }
    window.meetingNotes = { flushNotes: () => drafts.flushAll() }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', warn)
    return () => {
      delete window.meetingNotes
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', warn)
    }
  }, [drafts])
}
