import { use } from 'react'
import { useDevices, useSettings, useSpeechDevices } from '../../api/queries'
import type { Settings } from '../../api/types'
import { ErrorState, Loading } from '../../components/States'
import controls from '../../styles/controls.module.css'
import { SPACES } from '../../lib/engines'
import { hasRetention } from '../../lib/retention'
import { speechDeviceOptions } from '../../lib/speechDevices'
import type { ThemePreference } from '../../lib/theme'
import { SidebarButton } from '../sidebar/Sidebar'
import { SidebarToggleContext } from '../sidebar/sidebarToggle'
import { BackupSettings } from './BackupSettings'
import { CodeSettings } from './CodeSettings'
import { EnginesSettings } from './EnginesSettings'
import { ExportSettings } from './ExportSettings'
import { NumberField, SelectField, TextField, type Option } from './fields'
import { RetentionSettings } from './RetentionSettings'
import { SettingsNav } from './SettingsNav'
import styles from './SettingsPage.module.css'
import { SettingsSection } from './SettingsSection'
import { SETTINGS_SCROLL_ID } from './settingsSections'
import { SpeakersSettings } from './SpeakersSettings'
import { TagsSettings } from './TagsSettings'
import { TemplatesSettings } from './TemplatesSettings'
import { WordsSettings } from './WordsSettings'

const SILENCE_MINUTES = [5, 10, 15, 30, 60]
// The settings file allows values outside the list.
const silenceStops = (saved: number): Option[] => [
  { value: '0', label: 'Never' },
  ...[...new Set([...SILENCE_MINUTES, saved])]
    .filter((minutes) => minutes > 0)
    .sort((a, b) => a - b)
    .map((minutes) => ({ value: String(minutes), label: `After ${minutes} minutes` })),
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
  // The menu stands in the side menu; folded away, it comes beside the sections.
  const { away } = use(SidebarToggleContext)
  return (
    <div className={styles.page}>
      <div className={styles.bar}>
        <SidebarButton />
      </div>
      <div id={SETTINGS_SCROLL_ID} className={styles.scroll}>
        <div className={styles.layout}>
          {away === 'folded' && settings.data && (
            <SettingsNav place="page" absent={hasRetention(settings.data) ? [] : ['old-meetings']} />
          )}
          <div className={styles.reading}>
            <h1 className={styles.pageTitle}>Settings</h1>
            {settings.isPending && <Loading label="Loading settings" />}
            {settings.isError && (
              <ErrorState title="Settings could not be loaded" error={settings.error} onRetry={() => void settings.refetch()} />
            )}
            {settings.data && <Sections settings={settings.data} theme={theme} />}
          </div>
        </div>
      </div>
    </div>
  )
}

function Sections({ settings, theme }: { settings: Settings; theme: Props['theme'] }) {
  const devices = useDevices()
  const speech = useSpeechDevices().data
  const deviceOptions = (names: readonly string[] | undefined): Option[] => [
    { value: '', label: 'Windows default' },
    ...(names ?? []).map((name) => ({ value: name, label: name })),
  ]

  return (
    <>
      <EnginesSettings settings={settings} />
      <TemplatesSettings />

      <SettingsSection
        id="recording"
        title="Recording"
        settings={settings}
        keys={['mic_device', 'system_device', 'default_space', 'stop_after_silence_min']}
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
              onChange={(v) => d.choose('mic_device', v)}
              options={deviceOptions(devices.data?.mic)}
            />
            <SelectField
              label="Computer audio"
              hint="The output whose sound is recorded, usually your headset."
              value={d.get('system_device')}
              onChange={(v) => d.choose('system_device', v)}
              options={deviceOptions(devices.data?.system)}
            />
            <SelectField
              label="Default space"
              value={d.get('default_space')}
              onChange={(v) => d.choose('default_space', v === 'personal' ? 'personal' : 'work')}
              options={SPACES}
            />
            <SelectField
              label="Stop when the computer has been silent"
              hint="Listens only to the computer's sound: stops the recording when it has been silent this long, after at least a minute of sound. Talk in the room does not count, so keep this off for hybrid or in-person meetings."
              value={String(d.get('stop_after_silence_min'))}
              onChange={(v) => d.choose('stop_after_silence_min', Number(v))}
              options={silenceStops(d.get('stop_after_silence_min'))}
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
              onChange={(v) => d.choose('default_language', v)}
              options={LANGUAGES}
            />
            <SelectField
              label="Transcriber"
              value={d.get('transcriber')}
              onChange={(v) => d.choose('transcriber', v === 'faster-whisper' ? 'faster-whisper' : 'openvino')}
              options={[
                { value: 'openvino', label: 'OpenVINO (integrated graphics)' },
                { value: 'faster-whisper', label: 'faster-whisper (processor)' },
              ]}
            />
            {d.get('transcriber') === 'openvino' ? (
              <>
                <SelectField
                  label="Device"
                  hint={
                    speech?.devices.length
                      ? 'What this PC has. The processor is used when the chosen device cannot load the model.'
                      : 'GPU is the graphics built into the processor.'
                  }
                  value={d.get('openvino_device')}
                  onChange={(v) => d.choose('openvino_device', v)}
                  options={speechDeviceOptions(speech, d.get('openvino_device'))}
                />
                <TextField
                  label="Model"
                  value={d.get('openvino_model')}
                  onChange={(v) => d.set('openvino_model', v)}
                  onBlur={d.commit}
                />
                <TextField
                  label="Model revision"
                  hint="Change together with the model. Empty takes the latest."
                  value={d.get('openvino_model_revision')}
                  onChange={(v) => d.set('openvino_model_revision', v)}
                  onBlur={d.commit}
                />
              </>
            ) : (
              <>
                <TextField
                  label="Model"
                  value={d.get('whisper_model')}
                  onChange={(v) => d.set('whisper_model', v)}
                  onBlur={d.commit}
                />
                <TextField
                  label="Language detection model"
                  hint="Empty uses the model above."
                  value={d.get('whisper_detect_model')}
                  onChange={(v) => d.set('whisper_detect_model', v)}
                  onBlur={d.commit}
                />
                <SelectField
                  label="Compute type"
                  value={d.get('whisper_compute_type')}
                  onChange={(v) => d.choose('whisper_compute_type', v)}
                  options={COMPUTE_TYPES.map((t) => ({ value: t, label: t }))}
                />
                <NumberField
                  label="Batch size"
                  hint="1 turns batching off."
                  value={d.get('whisper_batch_size')}
                  onChange={(v) => d.set('whisper_batch_size', v)}
                  onBlur={d.commit}
                  onInvalid={() => d.discard('whisper_batch_size')}
                  min={1}
                  max={64}
                />
              </>
            )}
          </div>
        )}
      </SettingsSection>

      <SpeakersSettings settings={settings} />
      <WordsSettings />
      <TagsSettings />
      <CodeSettings defaultSpace={settings.default_space} />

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
            onBlur={d.commit}
            onInvalid={() => d.discard('audio_retention_hours')}
            min={0}
            max={24}
          />
        )}
      </SettingsSection>

      {hasRetention(settings) && <RetentionSettings settings={settings} />}

      <BackupSettings />
      <ExportSettings settings={settings} />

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
                className={controls.radio}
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
