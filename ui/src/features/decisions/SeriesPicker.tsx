import { useId, useRef, useState, type RefObject, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useSeries, useSetMeetingSeries } from '../../api/queries'
import type { Meeting } from '../../api/types'
import { Button } from '../../components/Button'
import floating from '../../components/Floating.module.css'
import { Menu, type MenuItem } from '../../components/Menu'
import { Popover } from '../../components/Popover'
import controls from '../../styles/controls.module.css'
import { TriggerText } from '../meeting/TriggerText'
import styles from './Decisions.module.css'

const MAX_NAME_CHARS = 80

interface Props {
  meeting: Meeting
  /** To open the menu from elsewhere, such as a line that needs a series first. */
  triggerRef?: RefObject<HTMLButtonElement | null>
}

/** The series this meeting belongs to: pick one, make one, or none. */
export function SeriesPicker({ meeting, triggerRef }: Props) {
  const series = useSeries()
  const set = useSetMeetingSeries(meeting.id)
  const [naming, setNaming] = useState(false)
  const nameId = useId()
  const [name, setName] = useState('')
  const anchor = useRef<HTMLDivElement>(null)
  const ownTrigger = useRef<HTMLButtonElement>(null)
  const trigger = triggerRef ?? ownTrigger
  const current = series.data?.find((s) => s.id === meeting.series_id)

  const items: MenuItem[] = [
    ...(series.data ?? []).map((s) => ({
      key: String(s.id),
      label: s.name,
      checked: s.id === meeting.series_id,
      onSelect: () => set.mutate({ id: s.id }),
    })),
    { key: 'none', label: 'No series', checked: meeting.series_id == null, onSelect: () => set.mutate({ id: null }) },
    {
      key: 'new',
      label: 'New series…',
      onSelect: () => {
        set.reset()
        setName('')
        setNaming(true)
      },
    },
  ]

  const create = (event: SubmitEvent) => {
    event.preventDefault()
    const typed = name.trim()
    if (!typed) return
    set.mutate(
      { name: typed },
      {
        onSuccess: () => {
          setNaming(false)
          trigger.current?.focus()
        },
      },
    )
  }

  return (
    <div className={floating.anchor} ref={anchor}>
      <Menu
        triggerRef={trigger}
        label="Series"
        buttonLabel={`Series: ${current?.name ?? 'none'}`}
        buttonClassName={styles.seriesPill}
        button={<TriggerText text={current?.name ?? 'None'} />}
        items={items}
      />
      {naming && (
        <Popover label="New series" anchor={anchor} trigger={trigger} onClose={() => setNaming(false)}>
          <form className={styles.newSeries} onSubmit={create}>
            <label htmlFor={nameId} className={styles.fieldLabel}>
              Name of the series
            </label>
            <input
              id={nameId}
              className={controls.input}
              value={name}
              maxLength={MAX_NAME_CHARS}
              data-autofocus
              onChange={(e) => setName(e.target.value)}
            />
            {set.error && (
              <p className={styles.error} role="alert">
                Not saved: {errorText(set.error)}
              </p>
            )}
            <div className={styles.formActions}>
              <Button size="sm" variant="ghost" onClick={() => setNaming(false)}>
                Cancel
              </Button>
              <Button size="sm" type="submit" variant="primary" disabled={set.isPending || !name.trim()}>
                Create
              </Button>
            </div>
          </form>
        </Popover>
      )}
      {set.error && !naming && (
        <p className={styles.error} role="alert">
          Not saved: {errorText(set.error)}
        </p>
      )}
    </div>
  )
}
