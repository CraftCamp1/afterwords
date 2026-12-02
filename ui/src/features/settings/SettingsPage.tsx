import type { MouseEvent } from 'react'
import { useDevices, useEngines, useSettings } from '../../api/queries'
import type { Settings } from '../../api/types'
import { CloudNotice } from '../../components/CloudNotice'
import { Icon } from '../../components/Icon'
import { ErrorState, Loading } from '../../components/States'
import { cx } from '../../lib/cx'
import { ENGINE_LIST, ENGINES, SPACES } from '../../lib/engines'
import type { ThemePreference } from '../../lib/theme'
import { NumberField, SelectField, TextField, type Option } from './fields'
import styles from './SettingsPage.module.css'
import { SettingsSection } from './SettingsSection'
import { SpeakersSettings } from './SpeakersSettings'
import { TagsSettings } from './TagsSettings'
import { TemplatesSettings } from './TemplatesSettings'
import { WordsSettings } from './WordsSettings'

const NAV = [
  { id: 'recording', label: 'Recording' },
  { id: 'engines', label: 'Summary engines' },
  { id: 'transcription', label: 'Transcription' },
  { id: 'speakers', label: 'Speaker labels' },
  { id: 'retention', label: 'Audio retention' },
  { id: 'words', label: 'Word list' },
  { id: 'templates', label: 'Templates' },
  { id: 'tags', label: 'Tags' },
  { id: 'appearance', label: 'Appearance' },
]

const LANGUAGES: Option[] = [
  { value: 'en', label: 'English' },
  { value: 'no', label: 'Norwegian' },
  { value: 'sv', label: 'Swedish' },
  { value: 'da', label: 'Danish' },
  { value: 'de', label: 'German' },
]

const COMPUTE_TYPES = ['int8', 'int8_float32', 'int8_float16', 'int16', 'float16', 'float32', 'auto', 'default']

interface Props {
  theme: { preference: ThemePreference; choose: (value: ThemePreference) => void }
}

export function SettingsPage({ theme }: Props) {
  const settings = useSettings()
  return (
    <main className={styles.page}>
      <nav className={styles.nav} aria-label="Settings sections">
        <h1 className={styles.pageTitle}>Settings</h1>
        <ul>
          {NAV.map((item) => (
            <li key={item.id}>
              <a href={`#/settings`} className={styles.navLink} onClick={(e) => jump(e, item.id)}>
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className={styles.content}>
        {settings.isPending && <Loading label="Loading settings" />}
        {settings.isError && (
          <ErrorState title="Settings could not be loaded" error={settings.error} onRetry={() => void settings.refetch()} />
        )}
        {settings.data && <Sections settings={settings.data} theme={theme} />}
      </div>
    </main>
  )
}

function jump(event: MouseEvent, id: string) {
  event.preventDefault()
  const target = document.getElementById(id)
  target?.scrollIntoView({ block: 'start' })
  target?.querySelector<HTMLElement>('h2')?.focus()
}

function Sections({ settings, theme }: { settings: Settings } & Props) {
  const devices = useDevices()
  const deviceOptions = (names: readonly string[] | undefined): Option[] => [
    { value: '', label: 'Windows default' },
    ...(names ?? []).map((name) => ({ value: name, label: name })),
  ]

  return (
    <>
      <SettingsSection
        id="recording"
        title="Recording"
        settings={settings}
        keys={['mic_device', 'system_device', 'default_space', 'default_engine']}
        description="Which devices are recorded, and the defaults for a new recording."
        extra={
          devices.data && !devices.data.available ? (
            <p className={styles.warning}>No devices listed: {devices.data.reason ?? 'audio support is missing.'}</p>
          ) : null
        }
      >
        {(d) => (
          <div className={styles.grid}>
            <SelectField
              label="Microphone"
              value={d.get('mic_device')}
              onChange={(v) => d.set('mic_device', v)}
              options={deviceOptions(devices.data?.mic)}
            />
            <SelectField
              label="Computer audio"
              hint="The output whose sound is recorded, usually your headset."
              value={d.get('system_device')}
              onChange={(v) => d.set('system_device', v)}
              options={deviceOptions(devices.data?.system)}
            />
            <SelectField
              label="Default space"
              value={d.get('default_space')}
              onChange={(v) => d.set('default_space', v === 'personal' ? 'personal' : 'work')}
              options={SPACES}
            />
            <SelectField
              label="Default summary engine"
              value={d.get('default_engine')}
              onChange={(v) => d.set('default_engine', v === 'claude' ? 'claude' : 'ollama')}
              options={ENGINE_LIST.map((e) => ({ value: e.name, label: e.label }))}
            />
            <div className={styles.wide}>
              <CloudNotice engine={d.get('default_engine')} compact />
            </div>
          </div>
        )}
      </SettingsSection>

      <SettingsSection
        id="engines"
        title="Summary engines"
        settings={settings}
        keys={['claude_model', 'ollama_model', 'ollama_url']}
        description="Transcription always runs on this PC. Only the summary can use the cloud."
        extra={<EngineStatusList />}
      >
        {(d) => (
          <div className={styles.grid}>
            <TextField
              label="Claude model"
              hint="Empty uses the Claude Code default."
              value={d.get('claude_model')}
              onChange={(v) => d.set('claude_model', v)}
            />
            <TextField
              label="Ollama model"
              hint="A model you have pulled, such as qwen3:14b."
              value={d.get('ollama_model')}
              onChange={(v) => d.set('ollama_model', v)}
            />
            <TextField
              label="Ollama address"
              hint="Must be on this PC."
              value={d.get('ollama_url')}
              onChange={(v) => d.set('ollama_url', v)}
            />
          </div>
        )}
      </SettingsSection>

      <SettingsSection
        id="transcription"
        title="Transcription"
        settings={settings}
        keys={[
          'default_language',
          'transcriber',
          'openvino_device',
          'openvino_model',
          'openvino_model_revision',
          'whisper_model',
          'whisper_detect_model',
          'whisper_compute_type',
          'whisper_batch_size',
        ]}
        description="The language is detected per meeting; the default is used when there is no speech to detect it from."
      >
        {(d) => (
          <div className={styles.grid}>
            <SelectField
              label="Default language"
              value={d.get('default_language')}
              onChange={(v) => d.set('default_language', v)}
              options={LANGUAGES}
            />
            <SelectField
              label="Transcriber"
              value={d.get('transcriber')}
              onChange={(v) => d.set('transcriber', v === 'faster-whisper' ? 'faster-whisper' : 'openvino')}
              options={[
                { value: 'openvino', label: 'OpenVINO (integrated graphics)' },
                { value: 'faster-whisper', label: 'faster-whisper (processor)' },
              ]}
            />
            {d.get('transcriber') === 'openvino' ? (
              <>
                <SelectField
                  label="Device"
                  hint="GPU is the graphics built into the processor."
                  value={d.get('openvino_device')}
                  onChange={(v) => d.set('openvino_device', v)}
                  options={[
                    { value: 'GPU', label: 'GPU (integrated graphics)' },
                    { value: 'CPU', label: 'CPU' },
                    { value: 'NPU', label: 'NPU (slow first load)' },
                  ]}
                />
                <TextField
                  label="Model"
                  value={d.get('openvino_model')}
                  onChange={(v) => d.set('openvino_model', v)}
                />
                <TextField
                  label="Model revision"
                  hint="Change together with the model. Empty takes the latest."
                  value={d.get('openvino_model_revision')}
                  onChange={(v) => d.set('openvino_model_revision', v)}
                />
              </>
            ) : (
              <>
                <TextField label="Model" value={d.get('whisper_model')} onChange={(v) => d.set('whisper_model', v)} />
                <TextField
                  label="Language detection model"
                  hint="Empty uses the model above."
                  value={d.get('whisper_detect_model')}
                  onChange={(v) => d.set('whisper_detect_model', v)}
                />
                <SelectField
                  label="Compute type"
                  value={d.get('whisper_compute_type')}
                  onChange={(v) => d.set('whisper_compute_type', v)}
                  options={COMPUTE_TYPES.map((t) => ({ value: t, label: t }))}
                />
                <NumberField
                  label="Batch size"
                  hint="1 turns batching off."
                  value={d.get('whisper_batch_size')}
                  onChange={(v) => d.set('whisper_batch_size', v)}
                  min={1}
                  max={64}
                />
              </>
            )}
          </div>
        )}
      </SettingsSection>

      <SpeakersSettings settings={settings} />

      <SettingsSection
        id="retention"
        title="Audio retention"
        settings={settings}
        keys={['audio_retention_hours']}
        description="Audio is deleted this many hours after transcription. 0 deletes it right away. Transcripts, summaries and notes are kept."
      >
        {(d) => (
          <NumberField
            label="Hours to keep audio"
            value={d.get('audio_retention_hours')}
            onChange={(v) => d.set('audio_retention_hours', v)}
            min={0}
            max={24}
          />
        )}
      </SettingsSection>

      <WordsSettings />
      <TemplatesSettings />
      <TagsSettings />

      <section id="appearance" className={styles.section} aria-labelledby="appearance-title">
        <h2 id="appearance-title" className={styles.sectionTitle} tabIndex={-1}>
          Appearance
        </h2>
        <fieldset className={styles.themes}>
          <legend className={styles.sectionText}>Follows Windows unless you pick light or dark. Remembered on this PC.</legend>
          {(['system', 'light', 'dark'] as const).map((value) => (
            <label key={value} className={styles.radio}>
              <input
                type="radio"
                name="theme"
                checked={theme.preference === value}
                onChange={() => theme.choose(value)}
              />
              {value === 'system' ? 'Same as Windows' : value === 'light' ? 'Light' : 'Dark'}
            </label>
          ))}
        </fieldset>
      </section>
    </>
  )
}

function EngineStatusList() {
  const engines = useEngines()
  if (engines.isPending) return <Loading label="Checking the engines" />
  if (engines.isError) return <ErrorState title="Engine status unknown" error={engines.error} />
  return (
    <ul className={styles.engines}>
      {engines.data.map((engine) => {
        const info = ENGINES[engine.name]
        return (
          <li key={engine.name} className={styles.engine}>
            <span className={cx(styles.engineMark, engine.usable ? styles.ok : styles.notOk)}>
              <Icon name={engine.usable ? 'check' : 'close'} size={14} />
            </span>
            <div>
              <p className={styles.engineName}>
                {info.label}
                <span className={styles.engineModel}>
                  {engine.name === 'claude' ? 'Claude' : 'Ollama'}
                  {engine.model ? `, ${engine.model}` : ''}
                </span>
              </p>
              <p className={styles.engineText}>
                {engine.usable ? 'Ready.' : 'Not ready.'} {engine.reason ?? engine.note ?? ''}
              </p>
              {info.cloud && <p className={styles.engineCloud}>Sends the transcript and your notes to Claude.</p>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
