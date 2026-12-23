import { useState, type CSSProperties } from 'react'
import { errorText } from '../../api/errors'
import { useMeeting, usePlaySpeakerClip, useRemoveSpeaker, useRenameSpeaker, useSetOwnSpeaker } from '../../api/queries'
import { stopClip } from '../../lib/playClip'
import type { MeetingDetail } from '../../api/types'
import { Icon } from '../../components/Icon'
import { cx } from '../../lib/cx'
import { personColor } from '../../lib/personColor'
import { canBeOwn, isRemovable, nameOf, needsName } from '../../lib/speakers'
import styles from './People.module.css'
import { RemoveSpeakerDialog } from './TranscriptDrawer'

type Speaker = MeetingDetail['speakers'][number]

export function Avatar({ speaker, small }: { speaker: Speaker; small?: boolean }) {
  const name = nameOf(speaker)
  const unnamed = needsName(speaker)
  const color = speaker.is_me ? 'var(--accent)' : unnamed ? undefined : personColor(name)
  return (
    <span className={cx(styles.avatar, small && styles.small, unnamed && styles.unnamedAvatar)} style={{ '--avatar': color } as CSSProperties} data-letter={unnamed ? '?' : (name.trim()[0] ?? '?').toUpperCase()} aria-hidden="true" />
  )
}

/** Everyone in the meeting, each name edited where it stands and saved on leaving the field. */
export function PeopleList({ meetingId, speakers }: { meetingId: number; speakers: readonly Speaker[] }) {
  return (
    <ul className={styles.list} aria-label="Participants">
      {speakers.map((speaker) => (
        <li key={speaker.label}>
          <Person meetingId={meetingId} speaker={speaker} />
        </li>
      ))}
    </ul>
  )
}

function Person({ meetingId, speaker }: { meetingId: number; speaker: Speaker }) {
  const rename = useRenameSpeaker(meetingId)
  const remove = useRemoveSpeaker(meetingId)
  const own = useSetOwnSpeaker(meetingId)
  const play = usePlaySpeakerClip(meetingId)
  const hasAudio = useMeeting(meetingId).data?.meeting.has_audio ?? false
  const [removing, setRemoving] = useState(false)
  const name = nameOf(speaker)
  const problem = rename.error ?? remove.error ?? own.error ?? play.error

  return (
    <div className={styles.row}>
      <Avatar speaker={speaker} />
      {/* Keyed by the name, so a rename from elsewhere shows here. */}
      <NameField key={name} speaker={speaker} onSave={(displayName) => rename.mutate({ label: speaker.label, displayName })} />
      {speaker.display_name && !speaker.added && <span className={styles.label}>{speaker.label}</span>}
      <span className={styles.actions}>
        {hasAudio && !speaker.added && (
          <button
            type="button"
            className={cx(styles.action, 'press')}
            onClick={() => (play.isPending ? stopClip() : play.mutate(speaker.label))}
            aria-label={play.isPending ? `Stop the clip of ${name}` : `Play a clip of ${name}`}
            title={play.isPending ? 'Stop' : 'Play a clip'}
          >
            <Icon name={play.isPending ? 'stop' : 'play'} size={14} />
          </button>
        )}
        {canBeOwn(speaker) && (
          <button
            type="button"
            className={cx(styles.own, 'press')}
            disabled={own.isPending}
            onClick={() => own.mutate(speaker.label)}
            aria-label={`${name} is me`}
            title="This voice is you. The two trade lines; redo the summary to correct it too."
          >
            This is me
          </button>
        )}
        {isRemovable(speaker) && (
          <button
            type="button"
            className={cx(styles.action, 'press')}
            disabled={remove.isPending}
            // Someone added by hand has no lines to lose, so there is nothing to confirm.
            onClick={() => (speaker.added ? remove.mutate(speaker.label) : setRemoving(true))}
            aria-label={`Remove ${name}`}
            title="Remove"
          >
            <Icon name="close" size={14} />
          </button>
        )}
      </span>
      {problem && (
        <span className={styles.error} role="alert">
          {errorText(problem)}
        </span>
      )}
      {removing && <RemoveSpeakerDialog meetingId={meetingId} speaker={speaker} onClose={() => setRemoving(false)} />}
    </div>
  )
}

function NameField({ speaker, onSave }: { speaker: Speaker; onSave: (displayName: string | null) => void }) {
  const name = nameOf(speaker)
  const [draft, setDraft] = useState(name)
  const save = () => {
    const value = draft.trim()
    // Emptied, or back to the detected label: the label is used again.
    const displayName = value && value !== speaker.label ? value : null
    if (displayName === (speaker.display_name ?? null)) setDraft(name)
    else onSave(displayName)
  }
  return (
    <input
      className={cx(styles.name, speaker.is_me && styles.me)}
      aria-label={`Name of ${speaker.label}`}
      value={draft}
      maxLength={100}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape' && draft !== name) {
          // Undoes the typing first; the next Escape closes the panel or drawer.
          e.preventDefault()
          e.stopPropagation()
          setDraft(name)
        }
      }}
    />
  )
}
