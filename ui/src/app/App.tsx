import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveState, useMeetings, useTags } from '../api/queries'
import { DeleteToast } from '../features/meeting/DeleteToast'
import { MeetingPane } from '../features/meeting/MeetingPane'
import { TranscriptDrawer } from '../features/meeting/TranscriptDrawer'
import { usePendingDeletes, usePendingDeletesState } from '../features/meeting/pendingDeletesContext'
import { RecordingPill } from '../features/recording/RecordingPill'
import { SettingsPage } from '../features/settings/SettingsPage'
import { SEARCH_INPUT_ID } from '../features/sidebar/searchFocus'
import { Sidebar } from '../features/sidebar/Sidebar'
import { SidebarToggleContext } from '../features/sidebar/sidebarToggle'
import { filtersToQuery, NO_FILTERS, withoutMissingTag, type Filters } from '../lib/filters'
import { parsePhrases, type HitFocus } from '../lib/search'
import { liveJobsByMeeting } from '../lib/status'
import { useStoredFlag } from '../lib/useStoredFlag'
import styles from './App.module.css'
import { meetingsRoute, parseRoute } from './route'
import { useRoute } from './useRoute'
import { useTheme } from './useTheme'

export const DRAWER_KEY = 'meetingnotes.transcriptOpen'
const MAIN_ID = 'main'

const focusMain = () => document.getElementById(MAIN_ID)?.focus()

export function App() {
  const [route, navigate] = useRoute()
  const [chosenFilters, setFilters] = useState<Filters>(NO_FILTERS)
  const [notice, setNotice] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useStoredFlag(DRAWER_KEY, true)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const sidebarTrigger = useRef<HTMLElement | null>(null)
  const sidebarWasOpen = useRef(false)
  const theme = useTheme()
  const live = useLiveState()
  const tags = useTags()
  const deletes = usePendingDeletes()
  const { pending } = usePendingDeletesState()
  const tagIds = useMemo(() => tags.data?.map((t) => t.id), [tags.data])
  const filters = useMemo(() => withoutMissingTag(chosenFilters, tagIds), [chosenFilters, tagIds])
  const query = useMemo(() => filtersToQuery(filters), [filters])
  const meetings = useMeetings(query)
  const liveJobs = useMemo(() => liveJobsByMeeting(live.snapshot?.jobs), [live.snapshot?.jobs])
  const recording = live.snapshot?.recording

  // A meeting waiting to be deleted stays hidden, also when Back leads to it.
  const routeId = route.view === 'meetings' ? route.meetingId : null
  const selectedId = routeId != null && pending.some((p) => p.id === routeId) ? null : routeId
  const q = route.view === 'meetings' ? route.q : ''
  const focus = route.view === 'meetings' ? route.focus : null
  const searching = q.trim() !== ''
  const searchPhrases = useMemo(() => parsePhrases(q), [q])
  const firstRun = meetings.data?.length === 0 && filters === NO_FILTERS && !searching

  // A transcript hit opens the drawer at its line.
  const wantsTranscript = focus?.tab === 'transcript'
  useEffect(() => {
    if (wantsTranscript && !drawerOpen) setDrawerOpen(true)
  }, [wantsTranscript, drawerOpen, setDrawerOpen])

  // The overlay sidebar takes focus when it opens and gives it back when it closes; a page that
  // changed underneath has lost its button, so focus goes to the page instead.
  useEffect(() => {
    if (sidebarOpen) {
      document.getElementById(SEARCH_INPUT_ID)?.focus()
    } else if (sidebarWasOpen.current) {
      const trigger = sidebarTrigger.current
      if (trigger?.isConnected) trigger.focus()
      else focusMain()
    }
    sidebarWasOpen.current = sidebarOpen
  }, [sidebarOpen])
  const sidebarToggle = useMemo(
    () => ({
      open: sidebarOpen,
      show: () => {
        sidebarTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        setSidebarOpen(true)
      },
    }),
    [sidebarOpen],
  )

  const openMeeting = (id: number | null, hit: HitFocus | null = null) => {
    // The page under the sidebar changes, so its button is about to go.
    if (sidebarOpen) sidebarTrigger.current = null
    setNotice(null)
    setSidebarOpen(false)
    navigate(meetingsRoute(id, q, hit))
  }
  const leaveMeeting = (message: string | null) => {
    navigate(meetingsRoute(null, q))
    setNotice(message)
  }
  // Runs after the debounce, so it reads the route as it is then, not as it was at the last render.
  const search = (next: string) => {
    const now = parseRoute(window.location.hash)
    const open = now.view === 'meetings' ? now : null
    navigate(meetingsRoute(open?.meetingId ?? null, next, open?.focus ?? null), { replace: true })
  }
  const openSettings = (section?: string) => {
    setSidebarOpen(false)
    navigate({ view: 'settings' })
    if (section) window.setTimeout(() => document.getElementById(section)?.scrollIntoView({ block: 'start' }), 0)
  }

  return (
    <SidebarToggleContext value={sidebarToggle}>
      <div className={styles.app}>
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          filters={filters}
          onFiltersChange={(next) => {
            setFilters(next)
            if (route.view !== 'meetings') openMeeting(selectedId)
          }}
          settingsOpen={route.view === 'settings'}
          onOpenSettings={() => openSettings()}
          query={q}
          onSearch={search}
          meetings={meetings}
          liveJobs={liveJobs}
          recording={recording}
          selectedId={selectedId}
          selectedFocus={focus}
          onOpen={openMeeting}
        />
        {sidebarOpen && <div className={styles.backdrop} aria-hidden="true" onClick={() => setSidebarOpen(false)} />}
        <main id={MAIN_ID} className={styles.main} tabIndex={-1}>
          <div className={styles.column}>
            {route.view === 'settings' ? (
              <SettingsPage theme={theme} />
            ) : (
              <MeetingPane
                meetingId={selectedId}
                focus={focus}
                searchPhrases={searching ? searchPhrases : []}
                liveJob={selectedId != null ? liveJobs.get(selectedId) : undefined}
                recording={recording}
                firstRun={firstRun}
                notice={notice}
                onGone={leaveMeeting}
                onDelete={(id, title) => {
                  deletes.schedule(id, title)
                  leaveMeeting(null)
                }}
                drawerOpen={drawerOpen}
                onToggleDrawer={() => setDrawerOpen(!drawerOpen)}
              />
            )}
            <RecordingPill live={live} firstRun={firstRun} onOpenMeeting={openMeeting} onOpenSettings={openSettings} />
            <DeleteToast
              onUndone={(ids) => {
                if (ids.length === 1 && ids[0] != null) openMeeting(ids[0])
              }}
              focusAfter={focusMain}
            />
          </div>
          {route.view === 'meetings' && selectedId != null && drawerOpen && (
            <TranscriptDrawer
              key={selectedId}
              meetingId={selectedId}
              focusLine={focus?.tab === 'transcript' ? focus.line : null}
              searchPhrases={searching ? searchPhrases : []}
              liveJob={liveJobs.get(selectedId)}
              onClose={() => setDrawerOpen(false)}
            />
          )}
        </main>
      </div>
    </SidebarToggleContext>
  )
}
