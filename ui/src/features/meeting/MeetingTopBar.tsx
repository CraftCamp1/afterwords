import { useEffect, useRef, useState } from 'react'
import { errorText } from '../../api/errors'
import {
  exportText,
  useExportFile,
  useExportFolders,
  useExportLogseq,
  useRedoSummary,
  useRetryMeeting,
  useTranscript,
  useUpdateMeeting,
} from '../../api/queries'
import type { MeetingDetail } from '../../api/types'
import { Button } from '../../components/Button'
import floating from '../../components/Floating.module.css'
import { Icon } from '../../components/Icon'
import { Menu, type MenuItem } from '../../components/Menu'
import { Popover } from '../../components/Popover'
import { cx } from '../../lib/cx'
import { ENGINES, SPACES } from '../../lib/engines'
import type { MeetingState } from '../../lib/status'
import { FLASH_MS, useSavedFlash } from '../../lib/useSavedFlash'
import { SidebarButton } from '../sidebar/Sidebar'
import { CopyForLlm } from './CopyForLlm'
import { EngineMenu } from './EngineMenu'
import { useNoteDraft, useNoteDrafts } from './noteDraftsContext'
import { TagPicker } from './TagPicker'
import styles from './MeetingTopBar.module.css'
import { TriggerText } from './TriggerText'
import { TRANSCRIPT_TOGGLE_ID } from './transcriptToggle'

interface Props {
  detail: MeetingDetail
  state: MeetingState
  drawerOpen: boolean
  onToggleDrawer: () => void
  onDelete: () => void
  onError: (message: string | null) => void
}

export function MeetingTopBar({ detail, state, drawerOpen, onToggleDrawer, onDelete, onError }: Props) {
  const { meeting } = detail
  const update = useUpdateMeeting(meeting.id)
  const [flash, setFlash] = useState<Flash | null>(null)
  const cloud = ENGINES[meeting.engine].cloud
  const change = (patch: Parameters<typeof update.mutate>[0]) => {
    onError(null)
    update.mutate(patch, { onError: (e) => onError(`Not saved: ${errorText(e)}`) })
  }

  useEffect(() => {
    if (!flash) return
    const timer = window.setTimeout(() => setFlash(null), flash.path ? PATH_FLASH_MS : FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [flash])

  return (
    <header className={styles.bar}>
      <div className={styles.left}>
        <SidebarButton />
        <Menu
          label="Space"
          button={<TriggerText text={SPACES.find((s) => s.value === meeting.space)?.label ?? ''} />}
          buttonLabel={`Space: ${meeting.space === 'personal' ? 'Personal' : 'Work'}`}
          buttonClassName={styles.ghost}
          items={SPACES.map((s) => ({
            key: s.value,
            label: s.label,
            checked: meeting.space === s.value,
            onSelect: () => change({ space: s.value }),
          }))}
        />
        <EngineMenu value={meeting.engine} onChange={(engine) => change({ engine })} label="Summary engine" />
        <TagPicker meeting={meeting} />
        {cloud && (
          <span className={styles.cloud} title="Summary is written by Claude">
            <Icon name="cloud" size={15} />
            <span className={styles.cloudText}>Summary is written by Claude</span>
          </span>
        )}
        <SaveStatus meetingId={meeting.id} flash={flash} />
      </div>
      <div className={styles.right}>
        <button
          id={TRANSCRIPT_TOGGLE_ID}
          type="button"
          className={cx(styles.transcript, drawerOpen && styles.transcriptOn, 'press')}
          aria-pressed={drawerOpen}
          title="Transcript"
          onClick={onToggleDrawer}
        >
          <Icon name="transcript" size={16} />
          <span className={styles.transcriptText}>Transcript</span>
        </button>
        <MoreMenu detail={detail} state={state} onDelete={onDelete} onError={onError} onFlash={setFlash} />
      </div>
    </header>
  )
}

/** A moment of status text; a file path stays longer, so it can be read. */
interface Flash {
  text: string
  /** Shown after the text, cut at its start when the bar is short, so the file name stays. */
  path?: string
}

const PATH_FLASH_MS = 8000

/** "Saved" for a moment after the notes are stored; a failure stays until the next save works. */
function SaveStatus({ meetingId, flash }: { meetingId: number; flash: Flash | null }) {
  const drafts = useNoteDrafts()
  const draft = useNoteDraft(meetingId)
  const status = draft?.status ?? 'saved'
  const [previous, setPrevious] = useState(status)
  const saved = useSavedFlash()
  if (status !== previous) {
    setPrevious(status)
    if (status === 'saved') saved.show()
  }

  if (status === 'failed') {
    return (
      <span className={styles.saved}>
        Not saved
        <Button size="sm" variant="accent" onClick={() => void drafts.flush(meetingId)}>
          Try again
        </Button>
      </span>
    )
  }
  if (flash?.path) {
    return (
      <span className={cx(styles.saved, styles.savedPath)} title={`${flash.text} ${flash.path}`}>
        {flash.text}
        <span className={styles.savedPathText}>
          <bdi>{flash.path}</bdi>
        </span>
      </span>
    )
  }
  const text = flash?.text ?? (saved.visible ? 'Saved' : null)
  return text ? <span className={styles.saved}>{text}</span> : null
}

function MoreMenu({
  detail,
  state,
  onDelete,
  onError,
  onFlash,
}: {
  detail: MeetingDetail
  state: MeetingState
  onDelete: () => void
  onError: (message: string | null) => void
  onFlash: (flash: Flash) => void
}) {
  const { meeting } = detail
  const [open, setOpen] = useState<'delete' | 'copy' | null>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const drafts = useNoteDrafts()
  const redo = useRedoSummary(meeting.id)
  const retry = useRetryMeeting(meeting.id)
  const exportFile = useExportFile(meeting.id)
  const exportLogseq = useExportLogseq(meeting.id)
  const folders = useExportFolders()
  const logseqProblem = folders.data && !folders.data.logseq_ready ? (folders.data.logseq_problem ?? '') : null

  const blocked =
    state.kind === 'recording' ? 'Stop the recording first'
    : state.kind === 'processing' ? 'Wait until processing is done'
    : null
  const busy = state.kind === 'processing' || state.kind === 'queued' || state.kind === 'recording'
  // The service's own rule for exports, so the menu and the answer agree.
  const unfinished =
    meeting.status === 'recording' ? 'Still recording'
    : meeting.status === 'queued' || meeting.status === 'processing' ? 'Still being processed'
    : null
  const draft = useNoteDraft(meeting.id)
  const cachedTranscript = useTranscript(meeting.id, false).data
  const nothingToCopy =
    !detail.summary &&
    !(draft?.text ?? detail.note).trim() &&
    (cachedTranscript ? cachedTranscript.segments.length === 0 : meeting.status === 'recording' || meeting.status === 'queued')

  // Typed notes go to the service first: it renders what it has stored. Nothing is exported
  // without them.
  const saveNotes = async () => {
    const saved = await drafts.saveNow(meeting.id)
    if (!saved) onError(`Notes not saved, so nothing was exported: ${errorText(drafts.get(meeting.id)?.error)}`)
    return saved
  }
  const failed = (e: unknown) => onError(`Export failed: ${errorText(e)}`)

  const copySummary = () => {
    onError(null)
    exportText(meeting.id, 'markdown', ['summary']).then(
      (result) =>
        navigator.clipboard.writeText(result.text).then(
          () => onFlash({ text: 'Summary copied' }),
          () => onError('Not copied: the clipboard could not be written.'),
        ),
      (e: unknown) => onError(`Not copied: ${errorText(e)}`),
    )
  }

  const saveFile = () => {
    onError(null)
    void saveNotes().then((saved) => {
      if (!saved) return
      exportFile.mutate(null, {
        onSuccess: (result) => onFlash({ text: 'Saved to', path: result.path }),
        onError: failed,
      })
    })
  }

  const sendToLogseq = () => {
    onError(null)
    void saveNotes().then((saved) => {
      if (!saved) return
      exportLogseq.mutate(null, {
        onSuccess: (result) =>
          onFlash({ text: `${result.replaced ? 'Updated in' : 'Sent to'} Logseq:`, path: result.page }),
        onError: failed,
      })
    })
  }

  const logseqBlocked = unfinished ?? logseqProblem?.replace(/\.$/, '')
  const items: MenuItem[] = [
    {
      key: 'copy-llm',
      label: 'Copy for LLM…',
      disabled: nothingToCopy,
      hint: nothingToCopy ? 'Nothing to copy yet' : undefined,
      onSelect: () => setOpen('copy'),
    },
    {
      key: 'copy-summary',
      label: 'Copy summary',
      disabled: !detail.summary,
      hint: detail.summary ? undefined : 'No summary yet',
      onSelect: copySummary,
    },
    {
      key: 'save-file',
      label: 'Save as Markdown file',
      disabled: unfinished != null,
      hint: unfinished ?? undefined,
      onSelect: saveFile,
    },
    {
      key: 'logseq',
      label: 'Send to Logseq',
      disabled: logseqBlocked != null,
      hint: logseqBlocked,
      onSelect: sendToLogseq,
    },
  ]
  if (state.kind === 'failed' && state.summary) {
    items.push({
      key: 'retry',
      label: 'Retry summary',
      onSelect: () => {
        onError(null)
        const after = { onError: (e: unknown) => onError(errorText(e)) }
        if (state.redo) redo.mutate(state.engine, after)
        else retry.mutate(undefined, after)
      },
    })
  } else if (meeting.status === 'done' && detail.summary) {
    items.push({
      key: 'redo',
      label: 'Redo summary',
      hint: `A new version with ${ENGINES[meeting.engine].label.toLowerCase()}. Earlier ones are kept.`,
      disabled: busy,
      onSelect: () => {
        onError(null)
        redo.mutate(meeting.engine, { onError: (e) => onError(errorText(e)) })
      },
    })
  }
  items.push({
    key: 'delete',
    label: 'Delete…',
    danger: true,
    disabled: blocked != null,
    hint: blocked ?? undefined,
    onSelect: () => setOpen('delete'),
  })

  return (
    <div className={floating.anchor} ref={anchor}>
      <Menu
        label="More actions"
        button={<Icon name="more" size={18} />}
        buttonLabel="More actions"
        buttonClassName={styles.iconButton}
        align="end"
        items={items}
        triggerRef={trigger}
      />
      {open === 'copy' && (
        <CopyForLlm
          meetingId={meeting.id}
          anchor={anchor}
          trigger={trigger}
          onClose={() => setOpen(null)}
          onCopied={() => {
            setOpen(null)
            onFlash({ text: 'Copied for LLM' })
            trigger.current?.focus()
          }}
        />
      )}
      {open === 'delete' && (
        <Popover label="Delete this meeting?" anchor={anchor} trigger={trigger} align="end" onClose={() => setOpen(null)}>
          <div className={styles.confirm}>
            <p className={styles.confirmTitle}>Delete “{meeting.title}”?</p>
            <p className={styles.confirmText}>
              Its transcript, summaries, your notes and any kept audio go too. You can undo for a few seconds.
            </p>
            <div className={styles.confirmActions}>
              <Button size="sm" variant="ghost" data-autofocus onClick={() => {
                setOpen(null)
                trigger.current?.focus()
              }}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setOpen(null)
                  void drafts.flush(meeting.id)
                  onDelete()
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        </Popover>
      )}
    </div>
  )
}
