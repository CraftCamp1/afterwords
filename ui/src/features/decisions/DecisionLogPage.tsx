import { useCallback, useId, useState } from 'react'
import { errorText } from '../../api/errors'
import {
  useDecisionLogText,
  useExportDecisionLog,
  useExportFolders,
  useRecordDecisionByHand,
  useSeries,
  useSeriesDecisions,
} from '../../api/queries'
import type { DecisionKind, DecisionVersion } from '../../api/types'
import { Button } from '../../components/Button'
import { Icon } from '../../components/Icon'
import { Menu, type MenuItem } from '../../components/Menu'
import { ErrorState, Loading } from '../../components/States'
import { parseDayKey } from '../../lib/dates'
import { chooseSaveFolder } from '../../lib/saveFolder'
import controls from '../../styles/controls.module.css'
import bar from '../meeting/MeetingTopBar.module.css'
import { PrintSheet } from '../meeting/PrintSheet'
import { SidebarButton } from '../sidebar/Sidebar'
import styles from './Decisions.module.css'
import { DecisionForm } from './DecisionsBlock'

const KIND_WORDS: Record<DecisionKind, string> = { agreed: 'Agreed', changed: 'Changed', dropped: 'Dropped' }

const dayText = (day: string) =>
  parseDayKey(day)?.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) ?? day

interface Props {
  /** From the address; without one, or with one that is gone, the first series shows. */
  seriesId: number | null
  onSeries: (id: number) => void
}

/** The log of one meeting series as a timeline, newest meeting first. */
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
                <ExportMenu key={shown.id} seriesId={shown.id} />
              </div>
              <AddByHand key={`add-${String(shown.id)}`} seriesId={shown.id} />
              <SeriesLog key={shown.id} seriesId={shown.id} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** A decision no meeting stands behind, such as a requirement agreed in a chat. */
function AddByHand({ seriesId }: { seriesId: number }) {
  const decisions = useSeriesDecisions(seriesId).data ?? []
  const record = useRecordDecisionByHand(seriesId)
  const [adding, setAdding] = useState(false)
  if (!adding) {
    return (
      <div className={styles.addByHand}>
        <Button onClick={() => setAdding(true)}>Add a decision</Button>
      </div>
    )
  }
  return (
    <div className={styles.addByHand}>
      <DecisionForm
        decisions={decisions}
        busy={record.isPending}
        onCancel={() => setAdding(false)}
        onRecord={(body) => record.mutate(body, { onSuccess: () => setAdding(false) })}
      />
      {record.error && (
        <p className={styles.error} role="alert">
          Not saved: {errorText(record.error)}
        </p>
      )}
    </div>
  )
}

function SeriesLog({ seriesId }: { seriesId: number }) {
  const log = useSeriesDecisions(seriesId)
  if (log.isPending) return <Loading label="Loading the decisions" />
  if (log.isError) return <ErrorState title="The decisions could not be loaded" error={log.error} onRetry={() => void log.refetch()} />
  const decisions = log.data
  if (decisions.length === 0) {
    return <p className={styles.muted}>Nothing in the log yet. Add a decision here, or on a meeting&apos;s Decisions tab.</p>
  }
  const newest = new Set(decisions.map((d) => d.versions[0]?.id))
  const versions = decisions.flatMap((d) => d.versions).sort((a, b) => a.number - b.number || a.id - b.id)
  const days = [...new Set(versions.map((v) => v.decided_on))].sort().reverse()

  return (
    <ol className={styles.timeline}>
      {days.map((day) => (
        <Day key={day} day={day} versions={versions.filter((v) => v.decided_on === day)} newest={newest} />
      ))}
    </ol>
  )
}

/** One meeting day on the timeline. A line a later meeting changed or dropped is dimmed. */
function Day({ day, versions, newest }: { day: string; versions: DecisionVersion[]; newest: Set<number | undefined> }) {
  const headingId = useId()
  const meetings = [...new Set(versions.map((v) => v.meeting_id).filter((id) => id != null))]
  return (
    <li className={styles.day} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.dayTitle}>
        {dayText(day)}
        {meetings.length === 1 && versions.every((v) => v.meeting_id != null) && (
          <a className={styles.logLink} href={`#/meetings/${String(meetings[0])}`}>
            Open meeting
          </a>
        )}
      </h2>
      <ul className={styles.entries}>
        {versions.map((v) => (
          <li key={v.id} className={styles.entry} data-replaced={newest.has(v.id) ? undefined : ''}>
            <span className={styles.number}>D-{v.number}</span>
            <span className={styles.kind} data-kind={v.kind}>
              {KIND_WORDS[v.kind]}
            </span>
            <p className={styles.entryText}>
              {v.text}
              {v.person && <span className={styles.muted}> ({v.person})</span>}
              {!newest.has(v.id) && <span className={styles.replaced}>Replaced later</span>}
            </p>
          </li>
        ))}
      </ul>
    </li>
  )
}

/** Writes one document for people without the app, or prints it; nothing is sent anywhere. */
function ExportMenu({ seriesId }: { seriesId: number }) {
  const exportLog = useExportDecisionLog(seriesId)
  const logText = useDecisionLogText(seriesId)
  const folders = useExportFolders()
  const [showPeople, setShowPeople] = useState(false)
  const [printing, setPrinting] = useState<{ id: number; text: string } | null>(null)
  const printed = useCallback(() => setPrinting(null), [])
  const busy = exportLog.isPending || logText.isPending
  const error = exportLog.error ?? logText.error
  const save = (format: 'word' | 'markdown') => {
    void chooseSaveFolder(folders.data?.export_dir).then((folder) => {
      if (folder !== null) exportLog.mutate({ format, showPeople, folder })
    })
  }
  const print = () =>
    logText.mutate(showPeople, { onSuccess: (r) => setPrinting((now) => ({ id: (now?.id ?? 0) + 1, text: r.text })) })
  const items: MenuItem[] = [
    {
      key: 'people',
      group: 'Export contains',
      label: 'Who decided',
      checked: showPeople,
      onSelect: () => setShowPeople(!showPeople),
    },
    { key: 'markdown', group: 'Send to', label: 'Markdown file', disabled: busy, onSelect: () => save('markdown') },
    { key: 'word', group: 'Send to', label: 'Word file', disabled: busy, onSelect: () => save('word') },
    { key: 'print', group: 'Send to', label: 'Print or PDF…', disabled: busy, onSelect: print },
  ]
  return (
    <div className={styles.exportMenu}>
      <Menu
        align="end"
        label="More actions"
        buttonLabel="More actions"
        buttonClassName={bar.iconButton}
        button={<Icon name="more" size={16} />}
        items={items}
      />
      <p className={styles.saved} role="status">
        {exportLog.data ? `Saved: ${exportLog.data.path}` : ''}
      </p>
      {error && (
        <p className={styles.error} role="alert">
          Not exported: {errorText(error)}
        </p>
      )}
      {printing && <PrintSheet key={printing.id} text={printing.text} onDone={printed} />}
    </div>
  )
}
