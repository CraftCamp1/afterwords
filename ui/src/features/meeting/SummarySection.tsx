import { useState, type MouseEvent, type Ref } from 'react'
import { errorText } from '../../api/errors'
import { useActionItems, useEditSummary, useEngines, useSummaries, useSummary } from '../../api/queries'
import type { EngineStatus, MeetingDetail, SummaryVersion } from '../../api/types'
import { Button } from '../../components/Button'
import { MarkdownView } from '../../components/Markdown'
import { Menu } from '../../components/Menu'
import { ErrorState, Loading } from '../../components/States'
import { linesIn, withoutLines } from '../../lib/actionItems'
import { writerName } from '../../lib/engines'
import { formatDateTime } from '../../lib/format'
import { matchSpans, type Phrase } from '../../lib/search'
import type { MeetingState } from '../../lib/status'
import bar from './MeetingTopBar.module.css'
import styles from './SummarySection.module.css'

function versionLabel(version: SummaryVersion, latest: boolean, engines: readonly EngineStatus[] | undefined): string {
  const when = formatDateTime(new Date(version.created_at))
  return `${when}, ${writerName(version, engines)}${latest ? ' (latest)' : ''}`
}

interface Props {
  detail: MeetingDetail
  state: MeetingState
  searchPhrases: readonly Phrase[]
  ref?: Ref<HTMLElement>
}

export function SummarySection({ detail, state, searchPhrases, ref }: Props) {
  const { meeting } = detail
  const versions = useSummaries(meeting.id, detail.summary != null)
  const engines = useEngines().data
  const [versionId, setVersionId] = useState<number | null>(null)
  const latestId = detail.summary?.id ?? null
  const older = useSummary(meeting.id, versionId != null && versionId !== latestId ? versionId : null)
  const latest = versionId == null || versionId === latestId
  const shown = latest ? detail.summary : older.data
  const items = useActionItems({ meeting_id: meeting.id }, detail.summary != null)
  // The latest version's action items are listed with their ticks below, so its own section can go:
  // not before they are there, nor while a search hit is in it. An older version shows its own.
  const ranges = shown?.action_item_lines
  const itemsShown = items.isSuccess && !items.isPlaceholderData
  const hitInSection = searchPhrases.length > 0 && matchSpans(linesIn(shown?.body_markdown ?? '', ranges), searchPhrases).length > 0
  const hide = latest && itemsShown && !hitInSection
  const text = shown ? (hide ? withoutLines(shown.body_markdown, ranges) : shown.body_markdown) : ''
  const startsWithHeading = /^\s*#{1,6}\s/.test(text)
  const save = useEditSummary(meeting.id)
  // The text being edited and the version it began from; null while the summary is only read.
  const [draft, setDraft] = useState<string | null>(null)
  const [base, setBase] = useState<{ id: number; text: string } | null>(null)
  const canEdit = latest && detail.summary != null && (state.kind === 'done' || state.kind === 'failed')
  const startEdit = () => {
    if (!detail.summary) return
    save.reset()
    setBase({ id: detail.summary.id, text: detail.summary.body_markdown })
    setDraft(detail.summary.body_markdown)
  }
  // A click in the text edits it; a link, or marking text to copy, does not.
  const editOnClick = (e: MouseEvent) => {
    if (!canEdit || (e.target as Element).closest('a, button, summary')) return
    if (window.getSelection()?.toString()) return
    startEdit()
  }
  const saveDraft = () => {
    if (draft == null || !base) return
    if (draft === base.text) {
      setDraft(null)
      return
    }
    save.mutate({ base_id: base.id, body_markdown: draft }, { onSuccess: () => setDraft(null) })
  }

  if (!detail.summary) {
    // A failure says so under the title; nothing more to add here.
    if (state.kind === 'failed') return null
    return (
      <section ref={ref} className={styles.section} aria-label="Summary">
        <p className={styles.waiting}>
          {state.kind === 'done' || state.kind === 'comparing'
            ? 'This meeting has no summary.'
            : 'The summary appears here when processing is done.'}
        </p>
      </section>
    )
  }

  return (
    <section ref={ref} className={styles.section} aria-label="Summary">
      {!startsWithHeading && <h2 className={styles.heading}>Summary</h2>}
      {versionId != null && versionId !== latestId && older.isPending && <Loading label="Loading the version" />}
      {versionId != null && versionId !== latestId && older.isError && <ErrorState error={older.error} />}
      {draft != null ? (
        <div>
          <textarea
            className={styles.editor}
            aria-label="Summary text"
            value={draft}
            autoFocus
            spellCheck
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && draft === base?.text) setDraft(null)
            }}
          />
          <div className={styles.editActions}>
            <Button size="sm" variant="primary" disabled={save.isPending || !draft.trim()} onClick={saveDraft}>
              Save
            </Button>
            <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => setDraft(null)}>
              Cancel
            </Button>
            {save.isError && (
              <p className={styles.problem} role="alert">
                {errorText(save.error)}
              </p>
            )}
          </div>
        </div>
      ) : (
        shown && (
          // The pencil below does the same for the keyboard.
          <div className={canEdit ? styles.editable : undefined} onClick={editOnClick}>
            <MarkdownView text={text} phrases={searchPhrases} />
          </div>
        )
      )}
      {shown && draft == null && (
        <div className={styles.byline}>
          <span>
            Written {formatDateTime(new Date(shown.created_at))}
          </span>
          {canEdit && (
            <Button size="sm" variant="ghost" icon="edit" onClick={startEdit}>
              Edit the summary
            </Button>
          )}
          {versions.data && versions.data.length > 1 && (
            <Menu
              label="Summary version"
              button={`${versions.data.length} versions`}
              buttonLabel="Summary version"
              buttonClassName={bar.ghost}
              items={versions.data.map((v, i) => ({
                key: String(v.id),
                label: versionLabel(v, i === 0, engines),
                checked: v.id === (versionId ?? latestId),
                onSelect: () => setVersionId(v.id),
              }))}
            />
          )}
        </div>
      )}
    </section>
  )
}
