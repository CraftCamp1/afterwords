import { useEffect, useState, type SubmitEvent } from 'react'
import { errorText } from '../../api/errors'
import { useImportAudio, useSettings, useSetup, useSpeakersStatus } from '../../api/queries'
import type { EngineName, Space } from '../../api/types'
import { Button } from '../../components/Button'
import { Checkbox } from '../../components/Checkbox'
import { CloudNotice } from '../../components/CloudNotice'
import { Dialog } from '../../components/Dialog'
import { EngineSelect } from '../../components/EngineSelect'
import { Field } from '../../components/Field'
import { cx } from '../../lib/cx'
import { useSpaceChoices } from '../../lib/spaces'
import { speakerDownloadNote } from '../../lib/speakers'
import { speechDownloadNote } from '../../lib/speechModel'
import { canPickFile, onFileDrag, pickAudioFile } from '../../shell/shell'
import controls from '../../styles/controls.module.css'
import styles from './NewRecordingDialog.module.css'

interface Props {
  /** The file to start with, as picked in Windows' dialog; null while closed. */
  file: string | null
  onClose: () => void
  onImported: (meetingId: number) => void
}

const AUDIO_FILE = /\.(wav|mp3|flac|ogg)$/i

export function ImportAudioDialog({ file, onClose, onImported }: Props) {
  return (
    <Dialog open={file != null} title="Import an audio file" onClose={onClose}>
      {file != null && <ImportForm file={file} onCancel={onClose} onImported={onImported} />}
    </Dialog>
  )
}

function ImportForm({ file, onCancel, onImported }: { file: string; onCancel: () => void; onImported: Props['onImported'] }) {
  const settings = useSettings()
  const spaces = useSpaceChoices()
  const importAudio = useImportAudio()
  const [path, setPath] = useState(file)
  const [title, setTitle] = useState('')
  const [space, setSpace] = useState<Space | null>(null)
  const [engine, setEngine] = useState<EngineName | null>(null)
  const [labelSpeakers, setLabelSpeakers] = useState<boolean | null>(null)
  // As for a recording: nothing starts before the defaults are here, so a missing answer can never pick the cloud engine.
  const ready = settings.data != null
  const chosenSpace = space ?? spaces.defaultKey
  const chosenEngine = engine ?? settings.data?.default_engine ?? 'ollama'
  const chosenLabels = labelSpeakers ?? settings.data?.label_speakers_default ?? false
  const downloadNote = speakerDownloadNote(useSpeakersStatus().data)
  const speechNote = speechDownloadNote(useSetup().data)

  const [dragging, setDragging] = useState(false)
  const [dropProblem, setDropProblem] = useState<string | null>(null)
  const desktop = canPickFile()
  useEffect(() => {
    if (!desktop) return
    let stop: (() => void) | null = null
    let gone = false
    void onFileDrag((state, paths) => {
      setDragging(state === 'over')
      if (state !== 'dropped') return
      const audio = paths.find((p) => AUDIO_FILE.test(p))
      if (audio) setPath(audio)
      setDropProblem(audio ? null : 'That is not a WAV, MP3, FLAC or OGG file.')
    })
      .then((unlisten) => {
        if (gone) unlisten()
        else stop = unlisten
      })
      // Choose file and the typed path still work.
      .catch(() => undefined)
    return () => {
      gone = true
      stop?.()
    }
  }, [desktop])

  const choose = () => {
    void pickAudioFile()
      .then((picked) => {
        if (!picked) return
        setPath(picked)
        setDropProblem(null)
      })
      // The typed path still works.
      .catch(() => undefined)
  }

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    if (!ready || !path.trim() || importAudio.isPending) return
    importAudio.mutate(
      { path: path.trim(), title: title.trim() || null, space: chosenSpace, engine: chosenEngine, label_speakers: chosenLabels },
      { onSuccess: (meeting) => onImported(meeting.id) },
    )
  }

  return (
    <form onSubmit={submit} className={styles.form}>
      <Field label="File" hint={desktop ? 'Drop a WAV, MP3, FLAC or OGG file on this window, or choose one.' : 'WAV, MP3, FLAC or OGG.'}>
        {(id, hint) => (
          <div className={cx(styles.fileRow, dragging && styles.fileRowDrop)}>
            <input
              id={id}
              aria-describedby={hint}
              className={controls.input}
              value={path}
              maxLength={1000}
              spellCheck={false}
              autoFocus={!file}
              onChange={(e) => {
                setPath(e.target.value)
                setDropProblem(null)
              }}
            />
            {desktop && <Button onClick={choose}>Choose file</Button>}
          </div>
        )}
      </Field>
      <Field label="Title" hint="Optional. Empty uses the file's name.">
        {(id, hint) => (
          <input
            id={id}
            aria-describedby={hint}
            className={controls.input}
            value={title}
            maxLength={300}
            autoFocus={!!file}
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
                name="import-space"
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
            <EngineSelect id={id} value={chosenEngine} onChange={setEngine} describedBy="import-audio-engine-note" disabled={!ready} />
            {ready && <CloudNotice engine={chosenEngine} id="import-audio-engine-note" />}
          </>
        )}
      </Field>
      <Checkbox
        label="Label speakers"
        checked={chosenLabels}
        onChange={setLabelSpeakers}
        disabled={!ready}
        hint={chosenLabels ? downloadNote : null}
      />
      {speechNote && <p className={styles.consent}>{speechNote}</p>}
      {settings.isPending && <p className={styles.consent}>Loading your default space and engine…</p>}
      {settings.isError && (
        <p className={styles.error} role="alert">
          Your settings could not be loaded, so the import cannot start yet. {errorText(settings.error)}{' '}
          <Button size="sm" variant="accent" onClick={() => void settings.refetch()}>
            Try again
          </Button>
        </p>
      )}
      {importAudio.isPending && (
        <p className={styles.consent} role="status">
          Closing this dialog does not stop the import. The meeting shows up in the list when the copy is done.
        </p>
      )}
      {dropProblem && (
        <p className={styles.error} role="alert">
          {dropProblem}
        </p>
      )}
      {importAudio.error && (
        <p className={styles.error} role="alert">
          Not imported: {errorText(importAudio.error)}
        </p>
      )}
      <div className={styles.actions}>
        <Button variant="ghost" onClick={onCancel}>
          {importAudio.isPending ? 'Close' : 'Cancel'}
        </Button>
        <Button type="submit" variant="primary" disabled={!ready || !path.trim() || importAudio.isPending}>
          {importAudio.isPending ? 'Copying the audio…' : 'Import and transcribe'}
        </Button>
      </div>
    </form>
  )
}
