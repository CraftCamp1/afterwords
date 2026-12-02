import { useEffect, useState } from 'react'
import { errorText } from '../../api/errors'
import { useRedoSummary, useSummaries, useSummary } from '../../api/queries'
import type { EngineName, MeetingDetail, SummaryVersion } from '../../api/types'
import { Button } from '../../components/Button'
import { CloudNotice } from '../../components/CloudNotice'
import { EngineSelect } from '../../components/EngineSelect'
import { Icon } from '../../components/Icon'
import { MarkdownView } from '../../components/Markdown'
import { EmptyState, ErrorState, Loading } from '../../components/States'
import { formatDateTime } from '../../lib/format'
import type { MeetingState } from '../../lib/status'
import controls from '../../styles/controls.module.css'
import styles from './SummaryTab.module.css'

const PROVIDER: Record<string, string> = { claude: 'Claude', ollama: 'Ollama on this PC' }

function versionLabel(version: SummaryVersion, latest: boolean): string {
  const when = formatDateTime(new Date(version.created_at))
  return `${when}, ${PROVIDER[version.engine] ?? version.engine}${latest ? ' (latest)' : ''}`
}

export function SummaryTab({ detail, state }: { detail: MeetingDetail; state: MeetingState }) {
  const { meeting } = detail
  const versions = useSummaries(meeting.id, detail.summary != null)
  const [versionId, setVersionId] = useState<number | null>(null)
  const latestId = detail.summary?.id ?? null
  const older = useSummary(meeting.id, versionId != null && versionId !== latestId ? versionId : null)
  const shown = versionId == null || versionId === latestId ? detail.summary : older.data

  if (!detail.summary) {
    return (
      <>
        <EmptyState title="No summary yet" flush>
          <p>
            {state.kind === 'recording'
              ? 'The summary is written after the recording stops and the transcript is ready.'
              : state.kind === 'failed'
                ? 'Processing stopped before a summary was written. Retry above to try again.'
                : state.kind === 'done'
                  ? 'This meeting has no summary.'
                  : 'The summary is written when processing reaches that step.'}
          </p>
        </EmptyState>
        {state.kind === 'done' && <RedoControls detail={detail} state={state} />}
      </>
    )
  }

  return (
    <div className={styles.tab}>
      <div className={styles.toolbar}>
        {shown ? (
          <p className={styles.byline}>
            Written {formatDateTime(new Date(shown.created_at))} with {PROVIDER[shown.engine] ?? shown.engine}
            {shown.model ? ` (${shown.model})` : ''}
          </p>
        ) : (
          <span />
        )}
        {versions.data && versions.data.length > 1 && (
          <label className={styles.versions}>
            <span className="visually-hidden">Summary version</span>
            <select
              className={controls.select}
              value={versionId ?? latestId ?? ''}
              onChange={(e) => setVersionId(Number(e.target.value))}
            >
              {versions.data.map((v, i) => (
                <option key={v.id} value={v.id}>
                  {versionLabel(v, i === 0)}
                </option>
              ))}
            </select>
          </label>
        )}
        {shown && <CopyButton text={shown.body_markdown} />}
      </div>

      {versionId != null && versionId !== latestId && older.isPending && <Loading label="Loading the version" />}
      {versionId != null && versionId !== latestId && older.isError && <ErrorState error={older.error} />}
      {shown && <MarkdownView text={shown.body_markdown} />}
      {/* After a failed redo the status panel above offers the next try. */}
      {state.kind !== 'failed' && <RedoControls detail={detail} state={state} />}
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (copied === 'idle') return
    const timer = window.setTimeout(() => setCopied('idle'), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])
  return (
    <Button
      size="sm"
      icon={<Icon name={copied === 'copied' ? 'check' : 'copy'} />}
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => setCopied('copied'),
          () => setCopied('failed'),
        )
      }
    >
      <span aria-live="polite">
        {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy as Markdown'}
      </span>
    </Button>
  )
}

function RedoControls({ detail, state }: { detail: MeetingDetail; state: MeetingState }) {
  const { meeting } = detail
  const redo = useRedoSummary(meeting.id)
  const [picked, setPicked] = useState<EngineName | null>(null)
  const engine = picked ?? meeting.engine
  const busy = state.kind === 'processing' || state.kind === 'queued' || state.kind === 'recording'
  const canRedo = meeting.status === 'done' && !busy

  return (
    <section className={styles.redo} aria-labelledby="redo-heading">
      <h2 id="redo-heading" className={styles.redoHeading}>
        Redo summary
      </h2>
      <p className={styles.redoText}>Writes a new version with your current notes. Earlier versions are kept.</p>
      <div className={styles.redoRow}>
        <EngineSelect value={engine} onChange={setPicked} ariaLabel="Engine for the new summary" disabled={!canRedo} />
        <Button onClick={() => redo.mutate(engine)} disabled={!canRedo || redo.isPending} icon={<Icon name="retry" />}>
          {redo.isPending ? 'Queuing…' : 'Redo summary'}
        </Button>
      </div>
      <CloudNotice engine={engine} compact />
      {redo.error && (
        <p className={styles.error} role="alert">
          {errorText(redo.error)}
        </p>
      )}
    </section>
  )
}
