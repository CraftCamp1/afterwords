import { useId, useState, type ReactNode, type Ref } from 'react'
import type { Comparison, Disagreement, Job, MeetingDetail, NoteSource } from '../../api/types'
import { Icon } from '../../components/Icon'
import { ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import { formatTimestamp } from '../../lib/format'
import { compareRun } from '../../lib/status'
import { CompareRunStatus } from './CompareControls'
import styles from './ComparisonView.module.css'
import { OLDER_VERSION_HINT, type ShownComparison } from './useShownComparison'

interface Props {
  detail: MeetingDetail
  liveJob: Job | undefined
  version: ShownComparison
  onOpenLine: (segmentId: number) => void
  headingRef: Ref<HTMLHeadingElement>
}

/** The comparison as its own view: disagreements side by side first, then what only one has, then the rest. */
export function ComparisonView({ detail, liveJob, version, onOpenLine, headingRef }: Props) {
  const { shown, older, olderQuery } = version
  const headingId = useId()
  const run = compareRun(detail.meeting, liveJob)
  const working = run.kind === 'queued' || run.kind === 'running'
  return (
    <section className={styles.view} aria-labelledby={headingId}>
      <h2 ref={headingRef} id={headingId} className={styles.heading} tabIndex={-1}>
        Comparison
      </h2>
      {older && <p className={styles.muted}>{OLDER_VERSION_HINT}</p>}
      <CompareRunStatus detail={detail} liveJob={liveJob} />
      {older && olderQuery.isPending && <Loading label="Loading the version" />}
      {older && olderQuery.isError && <ErrorState error={olderQuery.error} />}
      {shown && <Result comparison={shown} stale={shown.notes_changed && !working} onOpenLine={onOpenLine} />}
    </section>
  )
}

type Kind = 'all' | 'disagreements' | 'only' | 'both'

const whose = (source: NoteSource) => (source.mine ? 'You' : source.author)

/** Yours first, then the others in the order the run had them. */
function ordered(sources: readonly NoteSource[]): NoteSource[] {
  return [...sources.filter((s) => s.mine), ...sources.filter((s) => !s.mine)]
}

function Result({ comparison, stale, onOpenLine }: { comparison: Comparison; stale: boolean; onOpenLine: (segmentId: number) => void }) {
  const [kind, setKind] = useState<Kind>('all')
  const [person, setPerson] = useState<string | null>(null)
  const [bothOpen, setBothOpen] = useState(false)
  const sources = ordered(comparison.sources)
  const rank = (source: NoteSource) => {
    const i = sources.findIndex((s) => s.label === source.label)
    return i === -1 ? sources.length : i
  }

  const who = sources.some((s) => s.label === person) ? person : null
  const has = (source: NoteSource) => who == null || source.label === who
  const disagreements = comparison.disagreements.filter((d) => d.claims.some((c) => has(c.source)))
  const onlyInOne = comparison.only_in_one.filter((p) => has(p.source))
  const shared = comparison.shared.filter((p) => p.sources.some(has))
  const counts = { disagreements: disagreements.length, only: onlyInOne.length, both: shared.length }
  // A person can leave the chosen group empty; its chip is then disabled, so everything shows again.
  const showing: Kind = kind !== 'all' && counts[kind] === 0 ? 'all' : kind
  const show = (k: Kind) => showing === 'all' || showing === k

  const bySource = sources
    .map((source) => ({ source, points: onlyInOne.filter((p) => p.source.label === source.label) }))
    .filter((g) => g.points.length > 0)

  return (
    <>
      {stale && <p className={styles.muted}>The notes have changed since this comparison was made.</p>}
      {comparison.transcript_used && (
        <p className={styles.muted}>The transcript is evidence, not the truth. Check before you send.</p>
      )}
      <div className={styles.filters}>
        <Chips
          label="Show"
          value={showing}
          onChange={(k) => {
            setKind(k)
            if (k === 'both') setBothOpen(true)
          }}
          items={[
            { value: 'all', label: 'All' },
            { value: 'disagreements', label: `Disagreements (${String(counts.disagreements)})`, disabled: counts.disagreements === 0 },
            { value: 'only', label: `Only in one (${String(counts.only)})`, disabled: counts.only === 0 },
            { value: 'both', label: `In both (${String(counts.both)})`, disabled: counts.both === 0 },
          ]}
        />
        {sources.length > 2 && (
          <Chips
            label="Whose notes"
            value={who ?? ''}
            onChange={(label) => setPerson(label || null)}
            items={[{ value: '', label: 'Everyone' }, ...sources.map((s) => ({ value: s.label, label: whose(s) }))]}
          />
        )}
      </div>

      {show('disagreements') && (
        <Group title="Disagreements" count={counts.disagreements}>
          {disagreements.length === 0 ? (
            <p className={styles.muted}>No disagreements found.</p>
          ) : (
            <ul className={styles.disagreements}>
              {disagreements.map((item, i) => (
                <li key={i}>
                  <DisagreementBlock item={item} rank={rank} columns={sources.length} onOpenLine={onOpenLine} />
                </li>
              ))}
            </ul>
          )}
        </Group>
      )}

      {show('only') && (
        <Group title="Only in one" count={counts.only}>
          {bySource.length === 0 ? (
            <p className={styles.muted}>Nothing was only in one of the notes.</p>
          ) : (
            bySource.map(({ source, points }) => (
              <div key={source.label} className={styles.bySource}>
                <h4 className={styles.sourceHeading}>
                  <Tag source={source} />
                </h4>
                <ul className={styles.compact}>
                  {points.map((point, i) => (
                    <li key={i} className={styles.text}>
                      {point.text}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </Group>
      )}

      {show('both') && (
        <InBoth open={bothOpen} onToggle={() => setBothOpen(!bothOpen)} count={counts.both}>
          {shared.length === 0 ? (
            <p className={styles.muted}>Nothing was found in both.</p>
          ) : (
            <ul className={styles.compact}>
              {shared.map((point, i) => (
                <li key={i} className={styles.sharedPoint}>
                  {/* With two notes every point is in both; with more, say which have it. */}
                  {point.sources.length < sources.length && (
                    <span className={styles.tags}>
                      <span className="visually-hidden">In the notes of </span>
                      {[...point.sources].sort((a, b) => rank(a) - rank(b)).map((s) => (
                        <Tag key={s.label} source={s} />
                      ))}
                    </span>
                  )}
                  <span className={styles.text}>{point.text}</span>
                </li>
              ))}
            </ul>
          )}
        </InBoth>
      )}
    </>
  )
}

interface ChipItem<T extends string> {
  value: T
  label: string
  disabled?: boolean
}

/** Single choice, as the space filter in the sidebar. */
function Chips<T extends string>({ label, items, value, onChange }: { label: string; items: ChipItem<T>[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className={styles.chips}>
      {items.map((item) => {
        const on = item.value === value
        return (
          <button
            key={item.value}
            type="button"
            className={cx(styles.chip, on && styles.chipOn, 'press')}
            aria-pressed={on}
            disabled={item.disabled}
            onClick={() => onChange(item.value)}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const id = useId()
  return (
    <section className={styles.group} aria-labelledby={id}>
      <h3 id={id} className={styles.groupTitle}>
        {title} <span className={cx(styles.count, 'num')}>{count}</span>
      </h3>
      {children}
    </section>
  )
}

function InBoth({ open, onToggle, count, children }: { open: boolean; onToggle: () => void; count: number; children: ReactNode }) {
  const id = useId()
  return (
    <section className={styles.group} aria-labelledby={`${id}-title`}>
      <h3 className={styles.groupTitle}>
        <button
          id={`${id}-title`}
          type="button"
          className={cx(styles.disclosure, open && styles.disclosureOpen, 'press')}
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={onToggle}
        >
          <Icon name="chevron" size={14} />
          In both ({count})
        </button>
      </h3>
      <div id={`${id}-body`} hidden={!open}>
        {children}
      </div>
    </section>
  )
}

function Tag({ source }: { source: NoteSource }) {
  return <span className={cx(styles.tag, source.mine && styles.tagMine)}>{whose(source)}</span>
}

const COLUMN = [styles.col1, styles.col2, styles.col3]

function DisagreementBlock({
  item,
  rank,
  columns,
  onOpenLine,
}: {
  item: Disagreement
  rank: (source: NoteSource) => number
  /** One per note in the run, so a person keeps their column from one topic to the next. */
  columns: number
  onOpenLine: (segmentId: number) => void
}) {
  const { transcript } = item
  const supported = transcript.status === 'supports' ? transcript.supports : null
  const claims = [...item.claims].sort((a, b) => rank(a.source) - rank(b.source))
  const layout = columns === 2 ? styles.two : columns === 3 ? styles.three : styles.stacked
  return (
    <>
      <h4 className={styles.topic}>{item.topic}</h4>
      <ul className={cx(styles.claims, layout)}>
        {claims.map((claim) => {
          const isSupported = supported?.label === claim.source.label
          return (
            <li key={claim.source.label} className={cx(styles.claim, columns <= 3 && COLUMN[rank(claim.source)])}>
              <span className={styles.claimHead}>
                <Tag source={claim.source} />
                {isSupported && (
                  <span className={styles.supported}>
                    <Icon name="check" size={11} />
                    Supported<span className="visually-hidden"> by the transcript</span>
                  </span>
                )}
              </span>
              <p className={styles.text}>{claim.text}</p>
            </li>
          )
        })}
      </ul>
      {transcript.status !== 'no_transcript' && (
        <div className={styles.verdict}>
          <span>
            {supported
              ? `The transcript supports ${supported.mine ? 'you' : supported.author}`
              : 'The transcript does not settle this.'}
          </span>
          {transcript.lines.map((line) => (
            <button
              key={line.segment_id}
              type="button"
              className={cx(styles.chipLine, 'num', 'press')}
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
