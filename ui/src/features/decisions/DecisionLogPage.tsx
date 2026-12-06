import { useId, useState } from 'react'
import { errorText } from '../../api/errors'
import { useExportDecisionLog, useSeries, useSeriesDecisions } from '../../api/queries'
import type { Decision, DecisionKind, DecisionVersion } from '../../api/types'
import { Button } from '../../components/Button'
import { ErrorState, Loading } from '../../components/States'
import { parseDayKey } from '../../lib/dates'
import controls from '../../styles/controls.module.css'
import { SidebarButton } from '../sidebar/Sidebar'
import styles from './Decisions.module.css'

const KIND_WORDS: Record<DecisionKind, string> = { agreed: 'Agreed', changed: 'Changed', dropped: 'Dropped' }

const dayText = (day: string) =>
  parseDayKey(day)?.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) ?? day

interface Props {
  /** From the address; without one, or with one that is gone, the first series shows. */
  seriesId: number | null
  onSeries: (id: number) => void
}

/** The log of one meeting series: what its latest meeting decided, and every decision with its history. */
export function DecisionLogPage({ seriesId, onSeries }: Props) {
  const series = useSeries()
  const selectId = useId()
  const all = series.data ?? []
  const shown = all.find((s) => s.id === seriesId) ?? all[0]

  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <SidebarButton />
      </div>
      <div className={styles.scroll}>
        <div className={styles.reading}>
          <h1 className={styles.pageTitle}>Decision log</h1>
          {series.isPending && <Loading label="Loading the decision log" />}
          {series.isError && <ErrorState title="The decision log could not be loaded" error={series.error} onRetry={() => void series.refetch()} />}
          {series.data && !shown && (
            <p className={styles.muted}>No meeting series yet. Put a meeting in a series on its Decisions tab.</p>
          )}
          {shown && (
            <>
              <div className={styles.logBar}>
                <label htmlFor={selectId} className={styles.fieldLabel}>
                  Meeting series
                </label>
                <select
                  id={selectId}
                  className={`${controls.select} ${styles.seriesSelect}`}
                  value={shown.id}
                  onChange={(e) => onSeries(Number(e.target.value))}
                >
                  {all.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <SeriesLog key={shown.id} seriesId={shown.id} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function SeriesLog({ seriesId }: { seriesId: number }) {
  const log = useSeriesDecisions(seriesId)
  const latestId = useId()
  const allId = useId()
  if (log.isPending) return <Loading label="Loading the decisions" />
  if (log.isError) return <ErrorState title="The decisions could not be loaded" error={log.error} onRetry={() => void log.refetch()} />
  const decisions = log.data
  if (decisions.length === 0) {
    return <p className={styles.muted}>Nothing in the log yet. Decisions are added on a meeting&apos;s Decisions tab.</p>
  }
  const latest = decisions.flatMap((d) => d.versions.map((v) => v.decided_on)).reduce((a, b) => (a > b ? a : b))
  const atLatest = decisions.flatMap((d) => d.versions.filter((v) => v.decided_on === latest).reverse())

  return (
    <>
      <ExportBar seriesId={seriesId} />
      <section className={styles.logSection} aria-labelledby={latestId}>
        <h2 id={latestId} className={styles.title}>
          Latest meeting, {dayText(latest)}
        </h2>
        <ul className={styles.list}>
          {atLatest.map((v) => (
            <li key={v.id} className={styles.item}>
              <VersionLine version={v} numbered />
            </li>
          ))}
        </ul>
      </section>
      <section className={styles.logSection} aria-labelledby={allId}>
        <h2 id={allId} className={styles.title}>
          All decisions
        </h2>
        <ul className={styles.list}>
          {decisions.map((d) => (
            <li key={d.id} className={styles.item}>
              <DecisionEntry decision={d} />
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

function VersionLine({ version, numbered = false }: { version: DecisionVersion; numbered?: boolean }) {
  return (
    <p className={styles.text}>
      {numbered ? <span className={styles.number}>D-{version.number} </span> : <span className={styles.muted}>{dayText(version.decided_on)} </span>}
      <span className={styles.kind} data-kind={version.kind}>
        {KIND_WORDS[version.kind]}
      </span>{' '}
      {version.text}
      {version.person && <span className={styles.muted}> ({version.person})</span>}
      {version.meeting_id != null && (
        <>
          {' '}
          <a className={styles.logLink} href={`#/meetings/${String(version.meeting_id)}`}>
            Meeting
          </a>
        </>
      )}
    </p>
  )
}

function DecisionEntry({ decision }: { decision: Decision }) {
  const [newest, ...older] = decision.versions
  return (
    <div className={styles.line}>
      <h3 className={styles.decisionTitle} data-status={decision.status}>
        <span className={styles.number}>D-{decision.number}</span> {decision.title}
      </h3>
      {newest && <VersionLine version={newest} />}
      {older.length > 0 && (
        <details className={styles.history}>
          <summary>
            Earlier ({older.length})
          </summary>
          {older.map((v) => (
            <VersionLine key={v.id} version={v} />
          ))}
        </details>
      )}
    </div>
  )
}

/** Writes the page and files for people without the app; nothing is sent anywhere. */
function ExportBar({ seriesId }: { seriesId: number }) {
  const exportLog = useExportDecisionLog(seriesId)
  const [showPeople, setShowPeople] = useState(false)
  return (
    <div className={styles.exportBar}>
      <Button disabled={exportLog.isPending} onClick={() => exportLog.mutate(showPeople)}>
        {exportLog.isPending ? 'Exporting…' : 'Export as a page'}
      </Button>
      <label className={styles.checkLabel}>
        <input type="checkbox" className={controls.check} checked={showPeople} onChange={(e) => setShowPeople(e.target.checked)} />
        Show who decided
      </label>
      <p className={styles.muted} role="status">
        {exportLog.data ? `Saved: ${exportLog.data.page}` : ''}
      </p>
      {exportLog.error && (
        <p className={styles.error} role="alert">
          Not exported: {errorText(exportLog.error)}
        </p>
      )}
    </div>
  )
}
