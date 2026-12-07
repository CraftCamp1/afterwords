import { useId, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useDecisionActions, useMeetingDecisions, useSeriesDecisions } from '../../api/queries'
import type { Decision, DecisionKind, DecisionVersion, FoundDecision, Meeting, RecordDecision } from '../../api/types'
import { Button } from '../../components/Button'
import { ErrorState } from '../../components/States'
import { dayKey } from '../../lib/dates'
import controls from '../../styles/controls.module.css'
import styles from './Decisions.module.css'
import { SeriesPicker } from './SeriesPicker'

const KIND_WORDS: Record<DecisionKind, string> = { agreed: 'Agreed', changed: 'Changed', dropped: 'Dropped' }
const LOOKS = { same: 'the same as', changed: 'like a change to', dropped: 'like it drops' } as const
const OUTCOME_WORDS = { recorded: 'In the log', same: 'Same as before', ignored: 'Not a decision' } as const

const decisionName = (d: Pick<Decision, 'number' | 'title'>) => `D-${String(d.number)} ${d.title}`

/** What the meeting decided, confirmed line by line into the decision log of its series. */
export function DecisionsBlock({ meeting }: { meeting: Meeting }) {
  const view = useMeetingDecisions(meeting.id)
  const log = useSeriesDecisions(meeting.series_id ?? null)
  const { record, setAside, remove } = useDecisionActions(meeting.id)
  const [adding, setAdding] = useState(false)
  const headingId = useId()
  const decisions = log.data ?? []
  const problem = record.error ?? setAside.error ?? remove.error
  const busy = record.isPending || setAside.isPending || remove.isPending

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.title}>
        Decisions
      </h2>
      <div className={styles.seriesRow}>
        <span className={styles.muted}>Meeting series</span>
        <SeriesPicker meeting={meeting} />
        {meeting.series_id != null && (
          <a className={styles.logLink} href={`#/decisions/${String(meeting.series_id)}`}>
            Open the log
          </a>
        )}
      </div>
      {meeting.series_id == null ? (
        <>
          <p className={styles.muted}>
            Put the meeting in a series, such as all meetings with one customer, to keep a log of what the series
            decided, changed and dropped.
          </p>
          {view.data && view.data.found.length > 0 && (
            <>
              <h3 className={styles.subTitle}>Found in the {meeting.recorded ? 'summary' : 'combined summary'}</h3>
              <ul className={styles.list}>
                {view.data.found.map((line) => (
                  <li key={line.key} className={styles.item}>
                    <FoundLine
                      line={line}
                      decisions={decisions}
                      busy={busy}
                      onSetAside={(outcome) => setAside.mutate({ key: line.key, outcome })}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
          {problem && (
            <p className={styles.error} role="alert">
              Not saved: {errorText(problem)}
            </p>
          )}
        </>
      ) : (view.error ?? log.error) ? (
        <ErrorState
          title="The decisions could not be loaded"
          error={view.error ?? log.error}
          onRetry={() => {
            void view.refetch()
            void log.refetch()
          }}
        />
      ) : (
        view.data && (
          <>
            {view.data.found.length > 0 && (
              <>
                <h3 className={styles.subTitle}>Found in the {meeting.recorded ? 'summary' : 'combined summary'}</h3>
                <ul className={styles.list}>
                  {view.data.found.map((line) => (
                    <li key={line.key} className={styles.item}>
                      <FoundLine
                        line={line}
                        decisions={decisions}
                        busy={busy}
                        onRecord={(body) => record.mutate({ ...body, candidate_key: line.key })}
                        onSetAside={(outcome) => setAside.mutate({ key: line.key, outcome })}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3 className={styles.subTitle}>In the log from this meeting</h3>
            {view.data.recorded.length === 0 ? (
              <p className={styles.muted}>Nothing yet. Nothing goes in the log until you add it.</p>
            ) : (
              <ul className={styles.list}>
                {view.data.recorded.map((version) => (
                  <li key={version.id} className={styles.item}>
                    <Recorded version={version} elsewhere={version.series_id !== meeting.series_id} busy={busy} onRemove={() => remove.mutate(version.id)} />
                  </li>
                ))}
              </ul>
            )}
            {adding ? (
              <DecisionForm
                decisions={decisions}
                busy={busy}
                onCancel={() => setAdding(false)}
                onRecord={(body) => record.mutate(body, { onSuccess: () => setAdding(false) })}
              />
            ) : (
              <Button onClick={() => setAdding(true)}>Add a decision</Button>
            )}
            {problem && (
              <p className={styles.error} role="alert">
                Not saved: {errorText(problem)}
              </p>
            )}
          </>
        )
      )}
    </section>
  )
}

interface AboutProps {
  decisions: readonly Decision[]
  about: number | null
  kind: DecisionKind
  onChange: (about: number | null, kind: DecisionKind) => void
}

/** Which decision a line is about, and what happened to it; a new decision can only be agreed. */
function About({ decisions, about, kind, onChange }: AboutProps) {
  return (
    <>
      <select
        aria-label="About"
        className={controls.select}
        value={about ?? ''}
        onChange={(e) => {
          const next = e.target.value === '' ? null : Number(e.target.value)
          onChange(next, next == null ? 'agreed' : kind === 'agreed' ? 'changed' : kind)
        }}
      >
        <option value="">A new decision</option>
        {decisions.map((d) => (
          <option key={d.id} value={d.id}>
            {decisionName(d)}
          </option>
        ))}
      </select>
      {about != null && (
        <select
          aria-label="What happened to it"
          className={controls.select}
          value={kind}
          onChange={(e) => onChange(about, e.target.value as DecisionKind)}
        >
          <option value="changed">Changed</option>
          <option value="dropped">Dropped</option>
          <option value="agreed">Agreed again</option>
        </select>
      )}
    </>
  )
}

interface FoundProps {
  line: FoundDecision
  decisions: readonly Decision[]
  busy: boolean
  /** Without it the meeting has no series yet: the line can only be said not to be a decision. */
  onRecord?: (body: RecordDecision) => void
  onSetAside: (outcome: 'same' | 'ignored' | null) => void
}

function FoundLine({ line, decisions, busy, onRecord, onSetAside }: FoundProps) {
  const suggested = decisions.find((d) => d.id === line.suggestion?.decision_id)
  const [picked, setChoice] = useState<{ about: number | null; kind: DecisionKind } | null>(null)
  // A pick of a decision that has since left the log falls back to the suggestion.
  const choice = picked && (picked.about == null || decisions.some((d) => d.id === picked.about)) ? picked : null
  const about = choice ? choice.about : (suggested?.id ?? null)
  const kind = choice ? choice.kind : suggested ? (line.suggestion?.kind === 'dropped' ? 'dropped' : 'changed') : 'agreed'

  if (line.outcome) {
    return (
      <div className={styles.line}>
        <p className={styles.text}>{line.text}</p>
        <div className={styles.actions}>
          <span className={styles.state}>{OUTCOME_WORDS[line.outcome]}</span>
          {line.outcome !== 'recorded' && (
            <Button size="sm" variant="ghost" disabled={busy} aria-label={`Ask again about: ${line.text}`} onClick={() => onSetAside(null)}>
              Undo
            </Button>
          )}
        </div>
      </div>
    )
  }
  return (
    <div className={styles.line} role="group" aria-label={line.text}>
      <p className={styles.text}>{line.text}</p>
      {suggested && (
        <p className={styles.muted}>
          Looks {LOOKS[line.suggestion?.kind ?? 'changed']} {decisionName(suggested)}
        </p>
      )}
      <div className={styles.actions}>
        {onRecord && (
          <>
            <About decisions={decisions} about={about} kind={kind} onChange={(a, k) => setChoice({ about: a, kind: k })} />
            <Button size="sm" variant="primary" disabled={busy} onClick={() => onRecord({ kind, text: line.text, decision_id: about })}>
              Add to the log
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSetAside('same')}>
              Same as before
            </Button>
          </>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onSetAside('ignored')}>
          Not a decision
        </Button>
      </div>
    </div>
  )
}

function Recorded({ version, elsewhere, busy, onRemove }: { version: DecisionVersion; elsewhere: boolean; busy: boolean; onRemove: () => void }) {
  return (
    <div className={styles.line}>
      <p className={styles.text}>
        <span className={styles.kind} data-kind={version.kind}>
          {KIND_WORDS[version.kind]}
        </span>{' '}
        <span className={styles.number}>D-{version.number}</span> {version.text}
        {version.person && <span className={styles.muted}> ({version.person})</span>}
        {elsewhere && <span className={styles.muted}> In the log of the series the meeting was in before.</span>}
      </p>
      <div className={styles.actions}>
        <Button icon="trash" size="sm" variant="ghost" disabled={busy} aria-label={`Remove from the log: ${version.text}`} onClick={onRemove}>
          Remove
        </Button>
      </div>
    </div>
  )
}

interface FormProps {
  decisions: readonly Decision[]
  busy: boolean
  onCancel: () => void
  onRecord: (body: RecordDecision & { decided_on?: string }) => void
  /** For a decision no meeting stands behind: the day it was made, today unless changed. */
  withDay?: boolean
}

export function DecisionForm({ decisions, busy, onCancel, onRecord, withDay }: FormProps) {
  const id = useId()
  const [text, setText] = useState('')
  const [person, setPerson] = useState('')
  const [day, setDay] = useState(() => dayKey(new Date()))
  const [choice, setChoice] = useState<{ about: number | null; kind: DecisionKind }>({ about: null, kind: 'agreed' })
  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (!text.trim() || (withDay && !day)) return
    const body = { kind: choice.kind, text: text.trim(), person: person.trim() || null, decision_id: choice.about }
    onRecord(withDay ? { ...body, decided_on: day } : body)
  }
  return (
    <form className={styles.form} aria-label="Add a decision" onSubmit={submit}>
      <label htmlFor={`${id}-text`} className={styles.fieldLabel}>
        What was decided
      </label>
      <textarea id={`${id}-text`} className={controls.textarea} rows={2} maxLength={1000} value={text} autoFocus onChange={(e) => setText(e.target.value)} />
      <label htmlFor={`${id}-person`} className={styles.fieldLabel}>
        Who decided (optional)
      </label>
      <input id={`${id}-person`} className={controls.input} maxLength={100} value={person} onChange={(e) => setPerson(e.target.value)} />
      {withDay && (
        <>
          <label htmlFor={`${id}-day`} className={styles.fieldLabel}>
            Decided on
          </label>
          <input id={`${id}-day`} type="date" className={`${controls.input} ${styles.dayInput}`} value={day} max={dayKey(new Date())} onChange={(e) => setDay(e.target.value)} />
        </>
      )}
      <div className={styles.actions}>
        <About decisions={decisions} about={choice.about} kind={choice.kind} onChange={(about, kind) => setChoice({ about, kind })} />
        <Button size="sm" type="submit" variant="primary" disabled={busy || !text.trim() || (withDay && !day)}>
          Add to the log
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
