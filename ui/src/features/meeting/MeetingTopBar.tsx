import { useEffect, useRef, useState } from 'react'
import { errorText } from '../../api/errors'
import { useRedoSummary, useRetryMeeting, useUpdateMeeting } from '../../api/queries'
import type { MeetingDetail } from '../../api/types'
import { Button } from '../../components/Button'
import floating from '../../components/Floating.module.css'
import { Icon } from '../../components/Icon'
import { Menu, type MenuItem } from '../../components/Menu'
import { Popover } from '../../components/Popover'
import { cx } from '../../lib/cx'
import { ENGINES, SPACES } from '../../lib/engines'
import { meetingMarkdown } from '../../lib/meetingMarkdown'
import type { MeetingState } from '../../lib/status'
import { FLASH_MS, useSavedFlash } from '../../lib/useSavedFlash'
import { SidebarButton } from '../sidebar/Sidebar'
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
  const [flash, setFlash] = useState<string | null>(null)
  const cloud = ENGINES[meeting.engine].cloud
  const change = (patch: Parameters<typeof update.mutate>[0]) => {
    onError(null)
    update.mutate(patch, { onError: (e) => onError(`Not saved: ${errorText(e)}`) })
  }

  useEffect(() => {
    if (!flash) return
    const timer = window.setTimeout(() => setFlash(null), FLASH_MS)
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

/** "Saved" for a moment after the notes are stored; a failure stays until the next save works. */
function SaveStatus({ meetingId, flash }: { meetingId: number; flash: string | null }) {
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
  const text = flash ?? (saved.visible ? 'Saved' : null)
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
  onFlash: (text: string) => void
}) {
  const { meeting } = detail
  const [confirm, setConfirm] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const drafts = useNoteDrafts()
  const draft = useNoteDraft(meeting.id)
  const redo = useRedoSummary(meeting.id)
  const retry = useRetryMeeting(meeting.id)

  const blocked =
    state.kind === 'recording' ? 'Stop the recording first'
    : state.kind === 'processing' ? 'Wait until processing is done'
    : null
  const busy = state.kind === 'processing' || state.kind === 'queued' || state.kind === 'recording'

  const copy = () => {
    const text = meetingMarkdown({
      title: meeting.title,
      startedAt: meeting.started_at,
      durationMs: meeting.duration_ms,
      notes: draft?.text ?? detail.note,
      summary: detail.summary?.body_markdown ?? null,
    })
    navigator.clipboard.writeText(text).then(
      () => onFlash('Copied as Markdown'),
      () => onFlash('Copy failed'),
    )
  }

  const items: MenuItem[] = [{ key: 'copy', label: 'Copy as Markdown', onSelect: copy }]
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
    onSelect: () => setConfirm(true),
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
      {confirm && (
        <Popover label="Delete this meeting?" anchor={anchor} trigger={trigger} align="end" onClose={() => setConfirm(false)}>
          <div className={styles.confirm}>
            <p className={styles.confirmTitle}>Delete “{meeting.title}”?</p>
            <p className={styles.confirmText}>
              Its transcript, summaries, your notes and any kept audio go too. You can undo for a few seconds.
            </p>
            <div className={styles.confirmActions}>
              <Button size="sm" variant="ghost" data-autofocus onClick={() => {
                setConfirm(false)
                trigger.current?.focus()
              }}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setConfirm(false)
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
