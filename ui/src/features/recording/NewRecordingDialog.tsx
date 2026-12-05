import { useState, type SubmitEvent } from 'react'
import { useEngines, useRecordingControls, useSettings, useSetup, useSpeakersStatus } from '../../api/queries'
import { errorText } from '../../api/errors'
import type { EngineName, Space } from '../../api/types'
import { Button } from '../../components/Button'
import { Checkbox } from '../../components/Checkbox'
import { CloudNotice } from '../../components/CloudNotice'
import { Dialog } from '../../components/Dialog'
import { EngineSelect } from '../../components/EngineSelect'
import { Field } from '../../components/Field'
import { findEngine, participantNotice } from '../../lib/engines'
import { useSpaceChoices } from '../../lib/spaces'
import { speakerDownloadNote } from '../../lib/speakers'
import { speechDownloadNote } from '../../lib/speechModel'
import controls from '../../styles/controls.module.css'
import styles from './NewRecordingDialog.module.css'

interface Props {
  open: boolean
  onClose: () => void
  onStarted: (meetingId: number | null) => void
}

export function NewRecordingDialog({ open, onClose, onStarted }: Props) {
  return (
    <Dialog
      open={open}
      title="New recording"
      onClose={onClose}
    >
      {open && <StartForm onCancel={onClose} onStarted={onStarted} />}
    </Dialog>
  )
}

function StartForm({ onCancel, onStarted }: { onCancel: () => void; onStarted: Props['onStarted'] }) {
  const settings = useSettings()
  const spaces = useSpaceChoices()
  const { start } = useRecordingControls()
  const [title, setTitle] = useState('')
  const [space, setSpace] = useState<Space | null>(null)
  const [engine, setEngine] = useState<EngineName | null>(null)
  const [labelSpeakers, setLabelSpeakers] = useState<boolean | null>(null)
  // The defaults come from the settings; until they are here nothing can start, so a missing answer
  // can never pick the cloud engine.
  const ready = settings.data != null
  const chosenSpace = space ?? spaces.defaultKey
  const chosenEngine = engine ?? settings.data?.default_engine ?? 'ollama'
  const chosenLabels = labelSpeakers ?? settings.data?.label_speakers_default ?? false
  const downloadNote = speakerDownloadNote(useSpeakersStatus().data)
  const speechNote = speechDownloadNote(useSetup().data)
  const engines = useEngines()
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)

  const copyNotice = () => {
    // Before the settings are here the engine is not known, so the sentence must not say it stays on the PC.
    const status = ready ? findEngine(engines.data, chosenEngine) : undefined
    navigator.clipboard.writeText(participantNotice(status)).then(
      () => setCopied('yes'),
      () => setCopied('failed'),
    )
  }

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (!ready) return
    start.mutate(
      { title: title.trim() || null, space: chosenSpace, engine: chosenEngine, label_speakers: chosenLabels },
      { onSuccess: (status) => onStarted(status.meeting_id) },
    )
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      <Field label="Title" hint="Optional. You can change it later.">
        {(id, hint) => (
          <input
            id={id}
            aria-describedby={hint}
            className={controls.input}
            value={title}
            maxLength={300}
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
          />
        )}
      </Field>
      <fieldset className={styles.spaces}>
        <legend className={styles.legend}>Space</legend>
        <div className={styles.radios}>
          {spaces.options.map((s) => (
            <label key={s.value} className={styles.radio}>
              <input
                type="radio"
                className={controls.radio}
                name="space"
                value={s.value}
                checked={chosenSpace === s.value}
                onChange={() => setSpace(s.value)}
              />
              {s.label}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Summary engine">
        {(id) => (
          <>
            <EngineSelect
              id={id}
              value={chosenEngine}
              onChange={(next) => {
                setEngine(next)
                setCopied(null)
              }}
              describedBy="new-recording-engine-note"
              disabled={!ready}
            />
            {ready && <CloudNotice engine={chosenEngine} id="new-recording-engine-note" />}
          </>
        )}
      </Field>
      <Checkbox
        label="Label speakers"
        checked={chosenLabels}
        onChange={setLabelSpeakers}
        disabled={!ready}
        hint={
          <>
            Tells the other participants apart on the computer audio. Takes extra time after the meeting.
            {chosenLabels && downloadNote && <> {downloadNote}</>}
          </>
        }
      />
      <p className={styles.consent}>
        Tell the other participants that the meeting is recorded, and ask if that is OK. They see no sign of it
        on their side.{' '}
        <Button size="sm" variant="accent" onClick={copyNotice}>
          Copy a sentence for the chat
        </Button>{' '}
        <span role="status">
          {copied === 'yes' && 'Copied.'}
          {copied === 'failed' && 'Not copied: the clipboard could not be written.'}
        </span>
      </p>
      {speechNote && <p className={styles.consent}>{speechNote}</p>}
      {settings.isPending && <p className={styles.consent}>Loading your default space and engine…</p>}
      {settings.isError && (
        <p className={styles.error} role="alert">
          Your settings could not be loaded, so the recording cannot start yet. {errorText(settings.error)}{' '}
          <Button size="sm" variant="accent" onClick={() => void settings.refetch()}>
            Try again
          </Button>
        </p>
      )}
      {start.error && (
        <p className={styles.error} role="alert">
          {errorText(start.error)}
        </p>
      )}
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!ready || start.isPending}>
          {start.isPending ? 'Starting…' : 'Start recording'}
        </Button>
      </div>
    </form>
  )
}
