import { useState, type Ref } from 'react'
import { useActionItems, useEngines, useSummaries, useSummary } from '../../api/queries'
import type { EngineStatus, MeetingDetail, SummaryVersion } from '../../api/types'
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
      {shown && <MarkdownView text={text} phrases={searchPhrases} />}
      {shown && (
        <div className={styles.byline}>
          <span>
            Written {formatDateTime(new Date(shown.created_at))} with {writerName(shown, engines)}
            {shown.model ? `, ${shown.model}` : ''}
          </span>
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
