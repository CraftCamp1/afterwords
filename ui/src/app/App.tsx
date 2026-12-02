import { useMemo, useState } from 'react'
import { useLiveState, useMeetings, useTags } from '../api/queries'
import { filtersToQuery, NO_FILTERS, withoutMissingTag, type Filters } from '../lib/filters'
import { parsePhrases, type HitFocus } from '../lib/search'
import { liveJobsByMeeting } from '../lib/status'
import { MeetingList } from '../features/meetings/MeetingList'
import { MeetingPane } from '../features/meeting/MeetingPane'
import { SearchResults } from '../features/search/SearchResults'
import { TopBar } from '../features/recording/TopBar'
import { SettingsPage } from '../features/settings/SettingsPage'
import { Sidebar } from '../features/sidebar/Sidebar'
import styles from './App.module.css'
import { meetingsRoute, parseRoute } from './route'
import { useRoute } from './useRoute'
import { useTheme } from './useTheme'

export function App() {
  const [route, navigate] = useRoute()
  const [chosenFilters, setFilters] = useState<Filters>(NO_FILTERS)
  const [notice, setNotice] = useState<string | null>(null)
  const theme = useTheme()
  const live = useLiveState()
  const tags = useTags()
  const tagIds = useMemo(() => tags.data?.map((t) => t.id), [tags.data])
  const filters = useMemo(() => withoutMissingTag(chosenFilters, tagIds), [chosenFilters, tagIds])
  const query = useMemo(() => filtersToQuery(filters), [filters])
  const meetings = useMeetings(query)
  const liveJobs = useMemo(() => liveJobsByMeeting(live.snapshot?.jobs), [live.snapshot?.jobs])
  const recording = live.snapshot?.recording

  const selectedId = route.view === 'meetings' ? route.meetingId : null
  const q = route.view === 'meetings' ? route.q : ''
  const focus = route.view === 'meetings' ? route.focus : null
  const searching = q.trim() !== ''
  const searchPhrases = useMemo(() => parsePhrases(q), [q])

  const openMeeting = (id: number | null, hit: HitFocus | null = null) => {
    setNotice(null)
    navigate(meetingsRoute(id, q, hit))
  }
  const leaveMeeting = (message: string) => {
    navigate(meetingsRoute(null, q))
    setNotice(message)
  }
  // Runs after the debounce, so it reads the route as it is then, not as it was at the last render.
  const search = (next: string) => {
    const now = parseRoute(window.location.hash)
    const open = now.view === 'meetings' ? now : null
    navigate(meetingsRoute(open?.meetingId ?? null, next, open?.focus ?? null), { replace: true })
  }

  return (
    <div className={styles.app}>
      <TopBar live={live} onOpenMeeting={openMeeting} />
      <div className={styles.main}>
        <Sidebar
          filters={filters}
          onFiltersChange={(next) => {
            setFilters(next)
            if (route.view !== 'meetings') openMeeting(selectedId)
          }}
          settingsOpen={route.view === 'settings'}
          onOpenSettings={() => navigate({ view: 'settings' })}
          theme={theme}
          query={q}
          onSearch={search}
        />
        {route.view === 'settings' ? (
          <SettingsPage theme={theme} />
        ) : (
          <>
            {searching ? (
              <SearchResults
                q={q}
                query={query}
                filters={filters}
                onFiltersChange={setFilters}
                activeTag={tags.data?.find((t) => t.id === filters.tagId)}
                selectedId={selectedId}
                selectedFocus={focus}
                onOpen={openMeeting}
              />
            ) : (
              <MeetingList
                meetings={meetings}
                filters={filters}
                onFiltersChange={setFilters}
                liveJobs={liveJobs}
                selectedId={selectedId}
                onSelect={openMeeting}
              />
            )}
            <MeetingPane
              meetingId={selectedId}
              focus={focus}
              searchPhrases={searchPhrases}
              liveJob={selectedId != null ? liveJobs.get(selectedId) : undefined}
              recording={recording}
              hasMeetings={(meetings.data?.length ?? 0) > 0 || filters !== NO_FILTERS}
              notice={notice}
              onGone={leaveMeeting}
            />
          </>
        )}
      </div>
    </div>
  )
}
