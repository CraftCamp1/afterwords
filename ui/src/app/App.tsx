import { useMemo, useState } from 'react'
import { useLiveState, useMeetings, useTags } from '../api/queries'
import { filtersToQuery, NO_FILTERS, withoutMissingTag, type Filters } from '../lib/filters'
import { liveJobsByMeeting } from '../lib/status'
import { MeetingList } from '../features/meetings/MeetingList'
import { MeetingPane } from '../features/meeting/MeetingPane'
import { TopBar } from '../features/recording/TopBar'
import { SettingsPage } from '../features/settings/SettingsPage'
import { Sidebar } from '../features/sidebar/Sidebar'
import styles from './App.module.css'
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

  const openMeeting = (id: number | null) => {
    setNotice(null)
    navigate({ view: 'meetings', meetingId: id })
  }
  const leaveMeeting = (message: string) => {
    navigate({ view: 'meetings', meetingId: null })
    setNotice(message)
  }
  const selectedId = route.view === 'meetings' ? route.meetingId : null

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
        />
        {route.view === 'settings' ? (
          <SettingsPage theme={theme} />
        ) : (
          <>
            <MeetingList
              meetings={meetings}
              filters={filters}
              onFiltersChange={setFilters}
              liveJobs={liveJobs}
              selectedId={selectedId}
              onSelect={openMeeting}
            />
            <MeetingPane
              meetingId={selectedId}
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
