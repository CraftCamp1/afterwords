import { useEffect, useId, useRef, useState, type Ref } from 'react'
import { errorText } from '../../api/errors'
import { useComparisons, useEngines } from '../../api/queries'
import type { Comparison, ComparisonVersion, EngineStatus, Job, MeetingDetail } from '../../api/types'
import { Button } from '../../components/Button'
import { MarkdownView } from '../../components/Markdown'
import { Menu } from '../../components/Menu'
import { ErrorState, Loading } from '../../components/States'
import { writerName } from '../../lib/engines'
import { choicesSupported } from '../../lib/compare'
import { cx } from '../../lib/cx'
import { formatDateTime } from '../../lib/format'
import { useSaveAnnouncement } from '../../lib/useSaveAnnouncement'
import { useSavedFlash } from '../../lib/useSavedFlash'
import { ApplyChoices } from './ApplyChoices'
import { combinedKey, useCombinedDraft, useCombinedDrafts } from './combinedDraftsContext'
import styles from './Compare.module.css'
import bar from './MeetingTopBar.module.css'
import { OLDER_VERSION_HINT, type ShownComparison } from './useShownComparison'

const MAX_DRAFT_CHARS = 100_000

function versionLabel(version: ComparisonVersion, latest: boolean, engines: readonly EngineStatus[] | undefined): string {
  const when = formatDateTime(new Date(version.created_at))
  const how = version.updated_from != null ? ', with your choices' : ''
  return `${when}, ${writerName(version, engines)}${how}${version.edited ? ', edited' : ''}${latest ? ' (latest)' : ''}`
}

interface Props {
  detail: MeetingDetail & { comparison: Comparison }
  liveJob: Job | undefined
  version: ShownComparison
  onOpenComparison: () => void
  /** A compare job is queued or running: an edit typed now could be saved after the run's last check. */
  paused: boolean
  ref?: Ref<HTMLElement>
}

/** The combined draft to edit and send on, one line on what the comparison found, and the update with the choices. */
export function CompareResult({ detail, liveJob, version, onOpenComparison, paused, ref }: Props) {
  const meetingId = detail.meeting.id
  const latest = detail.comparison
  const updating = paused && Boolean((liveJob ?? detail.meeting.job)?.applies_choices)
  const versions = useComparisons(meetingId, true)
  const engines = useEngines().data
  const { shown, older, olderQuery, pickedId, pick } = version

  return (
    <section ref={ref} className={styles.section} aria-label="Combined summary">
      {older && olderQuery.isPending && <Loading label="Loading the version" />}
      {older && olderQuery.isError && <ErrorState error={olderQuery.error} />}
      {shown && (
        <>
          <CombinedNotes meetingId={meetingId} comparison={shown} older={older} paused={paused} updating={updating} />
          <div className={styles.byline}>
            <span>
              Written {formatDateTime(new Date(shown.created_at))}
            </span>
            {versions.data && versions.data.length > 1 && (
              <Menu
                label="Combined summary version"
                button={`${versions.data.length} versions`}
                buttonLabel={`${String(versions.data.length)} versions of the combined summary`}
                buttonClassName={bar.ghost}
                items={versions.data.map((v, i) => ({
                  key: String(v.id),
                  label: versionLabel(v, i === 0, engines),
                  checked: v.id === (pickedId ?? latest.id),
                  onSelect: () => pick(v.id),
                }))}
              />
            )}
          </div>
          <div className={styles.found}>
            <p>{foundText(shown)}</p>
            <Button size="sm" variant="accent" onClick={onOpenComparison}>
              See the differences
            </Button>
          </div>
          {!older && shown.disagreements.length > 0 && choicesSupported(shown) && (
            <div className={styles.found}>
              <ApplyChoices detail={detail} comparison={shown} liveJob={liveJob} above />
            </div>
          )}
        </>
      )}
    </section>
  )
}

const plural = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`

function foundText(comparison: Comparison): string {
  const disagreements = comparison.disagreements.length
  const only = comparison.only_in_one.length
  if (disagreements === 0 && only === 0) return 'The notes agree.'
  const first = disagreements === 0 ? 'No disagreements' : plural(disagreements, 'disagreement', 'disagreements')
  const second = only === 0 ? 'nothing only in one' : plural(only, 'point only in one', 'points only in one')
  return `${first}, ${second}.`
}

interface CombinedProps {
  meetingId: number
  comparison: Comparison
  older: boolean
  paused: boolean
  updating: boolean
}

function CombinedNotes({ meetingId, comparison, older, paused, updating }: CombinedProps) {
  const readOnly = older || paused
  const drafts = useCombinedDrafts()
  const key = combinedKey(meetingId, comparison.id)
  const draft = useCombinedDraft(key)
  const status = draft?.status ?? 'saved'
  const saved = useSavedFlash()
  const [previous, setPrevious] = useState(status)
  const announcement = useSaveAnnouncement(status, 'Combined summary')
  const headingId = useId()
  const noteId = useId()
  // Read as formatted text, like the summary; the Markdown shows only while editing.
  const [editing, setEditing] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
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
        <h2 id={headingId} className={styles.sectionTitle}>
          Combined summary
        </h2>
        {edited && <span className={styles.mark}>Edited</span>}
        {!readOnly && saved.visible && <span className={styles.mark}>Saved</span>}
        {!readOnly && (
          <Button
            ref={editButton}
            size="sm"
            variant="ghost"
            className={styles.editToggle}
            onClick={() => {
              if (editing) void drafts.flush(key)
              setEditing(!editing)
              // The other of the two takes the focus the click had.
              window.setTimeout(() => (editing ? editButton.current : editor.current)?.focus(), 0)
            }}
          >
            {editing ? 'Done' : 'Edit'}
          </Button>
        )}
      </div>
      {editing && !readOnly ? (
        <textarea
          ref={editor}
          className={styles.editor}
          aria-labelledby={headingId}
          value={text}
          spellCheck
          onChange={(e) => drafts.edit(key, e.target.value)}
          onBlur={() => void drafts.flush(key)}
        />
      ) : (
        <div role="group" aria-labelledby={headingId} aria-describedby={readOnly ? noteId : undefined} className={cx(readOnly && styles.paused)}>
          <MarkdownView text={older ? comparison.body_markdown : text} />
        </div>
      )}
      {readOnly && (
        <p id={noteId} className={styles.muted}>
          {older
            ? `${OLDER_VERSION_HINT} Only the latest version can be edited and is exported.`
            : updating
              ? 'Editing is paused while the combined summary is updated with your choices.'
              : 'Editing is paused while the notes are compared.'}
        </p>
      )}
      {!older && status === 'failed' && (
        <p className={styles.error}>
          {tooLong
            ? `The combined summary can be at most ${MAX_DRAFT_CHARS.toLocaleString('en-GB')} characters, so it is not saved.`
            : `${errorText(draft?.error)} Your text is kept here and saving is tried again every few seconds.`}
        </p>
      )}
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
    </div>
  )
}
