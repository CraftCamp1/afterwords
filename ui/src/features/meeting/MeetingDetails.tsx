import { useRef, useState } from 'react'
import type { MeetingDetail } from '../../api/types'
import { Button } from '../../components/Button'
import floating from '../../components/Floating.module.css'
import { Popover } from '../../components/Popover'
import { cx } from '../../lib/cx'
import { SHOWN_SPEAKERS, speakerLine, speakersInOrder } from '../../lib/speakers'
import styles from './MeetingDetails.module.css'
import { TagPicker } from './TagPicker'
import { SpeakerNames } from './TranscriptDrawer'

/** What is set on the meeting itself, as labelled rows under its title. */
export function MeetingDetails({ detail }: { detail: MeetingDetail }) {
  const { meeting, speakers } = detail
  return (
    <dl className={styles.rows}>
      <div className={styles.row}>
        <dt className={styles.label}>Tags</dt>
        <dd className={styles.value}>
          <TagPicker meeting={meeting} />
        </dd>
      </div>
      {speakers.length > 0 && (
        <div className={styles.row}>
          <dt className={styles.label}>Speakers</dt>
          <dd className={styles.value}>
            <Speakers meetingId={meeting.id} speakers={speakers} />
          </dd>
        </div>
      )}
    </dl>
  )
}

function Speakers({ meetingId, speakers: unsorted }: { meetingId: number; speakers: MeetingDetail['speakers'] }) {
  const speakers = speakersInOrder(unsorted)
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  return (
    <div className={cx(floating.anchor, styles.speakers)} ref={anchor}>
      <span>{speakerLine(speakers)}</span>
      <Button ref={trigger} size="sm" variant="ghost" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        {speakers.length > SHOWN_SPEAKERS ? 'Show all and rename' : 'Rename'}
      </Button>
      {open && (
        <Popover label="Rename speakers" anchor={anchor} trigger={trigger} onClose={() => setOpen(false)}>
          <div className={styles.rename}>
            <SpeakerNames meetingId={meetingId} speakers={speakers} />
          </div>
        </Popover>
      )}
    </div>
  )
}
