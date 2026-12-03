import { useEffect, useId, useState, type ReactNode, type Ref } from 'react'
import { errorText } from '../../api/errors'
import { useComparison, useComparisons } from '../../api/queries'
import type { Comparison, ComparisonVersion, Disagreement, NoteSource } from '../../api/types'
import { Menu } from '../../components/Menu'
import { ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import { providerName } from '../../lib/engines'
import { formatDateTime, formatTimestamp } from '../../lib/format'
import { useSaveAnnouncement } from '../../lib/useSaveAnnouncement'
import { useSavedFlash } from '../../lib/useSavedFlash'
import { combinedKey, useCombinedDraft, useCombinedDrafts } from './combinedDraftsContext'
import styles from './Compare.module.css'
import bar from './MeetingTopBar.module.css'

const MAX_DRAFT_CHARS = 100_000

function versionLabel(version: ComparisonVersion, latest: boolean): string {
  const when = formatDateTime(new Date(version.created_at))
  return `${when}, ${providerName(version.engine)}${version.edited ? ', edited' : ''}${latest ? ' (latest)' : ''}`
}

interface Props {
  meetingId: number
  /** The latest comparison. */
  latest: Comparison
  onOpenLine: (segmentId: number) => void
  /** A compare job is queued or running: an edit typed now could be saved after the run's last check. */
  paused: boolean
  ref?: Ref<HTMLElement>
}

/** The combined draft to edit and send on, then what the notes share and where they differ. */
export function CompareResult({ meetingId, latest, onOpenLine, paused, ref }: Props) {
  const versions = useComparisons(meetingId, true)
  const [versionId, setVersionId] = useState<number | null>(null)
  // A new run shows its own result, not the version picked before it.
  const [seenLatest, setSeenLatest] = useState(latest.id)
  if (seenLatest !== latest.id) {
    setSeenLatest(latest.id)
    setVersionId(null)
  }
  const olderId = versionId != null && versionId !== latest.id ? versionId : null
  const older = useComparison(meetingId, olderId)
  const shown = olderId == null ? latest : older.data

  return (
    <section ref={ref} className={styles.section} aria-label="Combined notes and comparison">
      {olderId != null && older.isPending && <Loading label="Loading the version" />}
      {olderId != null && older.isError && <ErrorState error={older.error} />}
      {shown && (
        <>
          <CombinedNotes meetingId={meetingId} comparison={shown} older={olderId != null} paused={paused} />
          <div className={styles.byline}>
            <span>
              Written {formatDateTime(new Date(shown.created_at))} with {providerName(shown.engine)}
              {shown.model ? ` (${shown.model})` : ''}
            </span>
            {versions.data && versions.data.length > 1 && (
              <Menu
                label="Combined notes version"
                button={`${versions.data.length} versions`}
                buttonLabel={`${String(versions.data.length)} versions of the combined notes`}
                buttonClassName={bar.ghost}
                items={versions.data.map((v, i) => ({
                  key: String(v.id),
                  label: versionLabel(v, i === 0),
                  checked: v.id === (versionId ?? latest.id),
                  onSelect: () => setVersionId(v.id),
                }))}
              />
            )}
          </div>
          <ComparisonView comparison={shown} onOpenLine={onOpenLine} />
        </>
      )}
    </section>
  )
}

interface CombinedProps {
  meetingId: number
  comparison: Comparison
  older: boolean
  paused: boolean
}

function CombinedNotes({ meetingId, comparison, older, paused }: CombinedProps) {
  const readOnly = older || paused
  const drafts = useCombinedDrafts()
  const key = combinedKey(meetingId, comparison.id)
  const draft = useCombinedDraft(key)
  const status = draft?.status ?? 'saved'
  const saved = useSavedFlash()
  const [previous, setPrevious] = useState(status)
  const announcement = useSaveAnnouncement(status, 'Combined notes')
  const headingId = useId()
  const noteId = useId()
  if (status !== previous) {
    setPrevious(status)
    if (status === 'saved') saved.show()
  }
  const text = draft?.text ?? comparison.body_markdown
  const edited = comparison.edited || (draft != null && draft.text !== comparison.generated_markdown)
  const tooLong = text.length > MAX_DRAFT_CHARS

  // Leaving the meeting saves at once, as for your notes.
  useEffect(() => () => void drafts.flush(key), [drafts, key])

  return (
    <div>
      <div className={styles.labelRow}>
        <h2 id={headingId} className={styles.label}>
          Combined notes
        </h2>
        {edited && <span className={styles.mark}>Edited</span>}
        {!readOnly && saved.visible && <span className={styles.mark}>Saved</span>}
      </div>
      <textarea
        className={styles.editor}
        aria-labelledby={headingId}
        aria-describedby={readOnly ? noteId : undefined}
        value={older ? comparison.body_markdown : text}
        readOnly={readOnly}
        spellCheck={!readOnly}
        onChange={(e) => drafts.edit(key, e.target.value)}
        onBlur={() => {
          if (!readOnly) void drafts.flush(key)
        }}
      />
      {readOnly && (
        <p id={noteId} className={styles.muted}>
          {older
            ? 'An earlier version, shown as it was saved. Only the latest version can be edited and is exported.'
            : 'Editing is paused while the notes are compared.'}
        </p>
      )}
      {!older && status === 'failed' && (
        <p className={styles.error}>
          {tooLong
            ? `The combined notes can be at most ${MAX_DRAFT_CHARS.toLocaleString('en-GB')} characters, so they are not saved.`
            : `${errorText(draft?.error)} Your text is kept here and saving is tried again every few seconds.`}
        </p>
      )}
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
    </div>
  )
}

function ComparisonView({ comparison, onOpenLine }: { comparison: Comparison; onOpenLine: (segmentId: number) => void }) {
  const { shared, only_in_one: onlyInOne, disagreements } = comparison
  return (
    <div className={styles.comparison}>
      <h2 className={styles.heading}>Comparison</h2>
      {comparison.transcript_used && (
        <p className={styles.muted}>The transcript is evidence, not the truth. Check before you send.</p>
      )}
      <Group title="In both" count={shared.length} empty="Nothing was found in both.">
        {shared.map((point, i) => (
          <li key={i} className={styles.point}>
            <Sources sources={point.sources} />
            <p className={styles.pointText}>{point.text}</p>
          </li>
        ))}
      </Group>
      <Group title="Only in one" count={onlyInOne.length} empty="Nothing was only in one of the notes.">
        {onlyInOne.map((point, i) => (
          <li key={i} className={styles.point}>
            <Sources sources={[point.source]} />
            <p className={styles.pointText}>{point.text}</p>
          </li>
        ))}
      </Group>
      <Group title="Disagreements" count={disagreements.length} empty="The notes do not disagree.">
        {disagreements.map((item, i) => (
          <li key={i} className={styles.point}>
            <DisagreementView item={item} onOpenLine={onOpenLine} />
          </li>
        ))}
      </Group>
    </div>
  )
}

function Group({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className={styles.group} aria-labelledby={id}>
      <h3 id={id} className={styles.groupTitle}>
        {title} <span className={cx(styles.count, 'num')}>{count}</span>
      </h3>
      {count === 0 ? <p className={styles.muted}>{empty}</p> : <ul className={styles.points}>{children}</ul>}
    </section>
  )
}

const whose = (source: NoteSource) => (source.mine ? 'You' : source.author)

function Tag({ source }: { source: NoteSource }) {
  return <span className={cx(styles.tag, source.mine && styles.tagMine)}>{whose(source)}</span>
}

function Sources({ sources }: { sources: readonly NoteSource[] }) {
  return (
    <span className={styles.tags}>
      <span className="visually-hidden">From </span>
      {sources.map((source) => (
        <Tag key={source.label} source={source} />
      ))}
    </span>
  )
}

function DisagreementView({ item, onOpenLine }: { item: Disagreement; onOpenLine: (segmentId: number) => void }) {
  const { transcript } = item
  return (
    <>
      <h4 className={styles.topic}>{item.topic}</h4>
      <ul className={styles.claims}>
        {item.claims.map((claim) => (
          <li key={claim.source.label} className={styles.claim}>
            <Sources sources={[claim.source]} />
            <p className={styles.pointText}>{claim.text}</p>
          </li>
        ))}
      </ul>
      {transcript.status !== 'no_transcript' && (
        <div className={styles.verdict}>
          <span>
            {transcript.status === 'supports' && transcript.supports
              ? `The transcript supports ${transcript.supports.mine ? 'you' : transcript.supports.author}`
              : 'The transcript does not settle this.'}
          </span>
          {transcript.lines.map((line) => (
            <button
              key={line.segment_id}
              type="button"
              className={cx(styles.chip, 'num', 'press')}
              aria-label={`Open the transcript at ${formatTimestamp(line.start_ms)}`}
              title={line.speaker ? `${line.speaker}: ${line.text}` : line.text}
              onClick={() => onOpenLine(line.segment_id)}
            >
              {formatTimestamp(line.start_ms)}
            </button>
          ))}
          {transcript.comment && <span className={styles.comment}>{transcript.comment}</span>}
        </div>
      )}
    </>
  )
}
