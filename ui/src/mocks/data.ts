// Invented sample data for the mock mode and the tests. Times are relative to "now" so the list
// always has a Today and a Yesterday.
import type {
  AudioDevices,
  EngineName,
  EngineStatus,
  Job,
  Segment,
  Settings,
  Space,
  Speaker,
  Summary,
  Template,
} from '../api/types'

export type Scenario = 'default' | 'recording' | 'empty' | 'nomic'

export interface MockTag {
  id: number
  name: string
  color: string | null
}

export interface MockMeeting {
  id: number
  title: string
  started_at: string
  ended_at: string | null
  duration_ms: number | null
  language: string | null
  space: Space
  status: 'recording' | 'queued' | 'processing' | 'done' | 'failed'
  engine: EngineName
  label_speakers: boolean
  labels_state: 'done' | 'skipped' | 'failed' | null
  labels_reason: string | null
  has_audio: boolean
  tagIds: number[]
  note: string
  speakers: Speaker[]
  segments: Segment[]
}

export interface MockDb {
  revision: number
  meetings: MockMeeting[]
  tags: MockTag[]
  summaries: Summary[]
  jobs: Job[]
  /** When a job started running, for the moving progress in mock mode. */
  jobStarted: Map<number, number>
  settings: Settings
  /** Whether a Hugging Face token is set; the mock never keeps the value. */
  speakersToken: boolean
  words: string[]
  templates: Template[]
  devices: AudioDevices
  recording: {
    meetingId: number
    state: 'recording' | 'paused'
    startedAt: number
    pausedMs: number
    pausedAt: number | null
    /** For trying a computer-audio track that stays silent. */
    systemSilent?: boolean
  } | null
  nextId: number
  /** Files the mock export wrote, by meeting and target, so a re-export says it replaced one. */
  exported: Map<string, string>
  /** For trying a failed export: the service's answer to every write. */
  exportFailure: { status: number; detail: string } | null
}

const MIN = 60_000
const HOUR = 60 * MIN

function at(daysAgo: number, hour: number, minute: number, now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, hour, minute)
}

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z')

const TAGS: MockTag[] = [
  { id: 1, name: 'Team', color: '#2f6fb0' },
  { id: 2, name: 'Planning', color: '#7a4fb5' },
  { id: 3, name: 'Design', color: '#c2417a' },
  { id: 4, name: 'Vendor', color: '#b26a00' },
  { id: 5, name: 'Architecture', color: '#2e7d4f' },
  { id: 6, name: 'Drift', color: '#c0392b' },
  { id: 7, name: 'Customer', color: '#127c88' },
  { id: 8, name: 'Hiring', color: null },
  { id: 9, name: 'Follow-up', color: '#5f6b7a' },
]

const SUMMARY_SYNC = `## Summary

The team went through what is left before the March release. Two items are at risk: the export dialog and the migration of old notes. The group agreed to cut the export dialog from this release and to move the migration to the first week.

## Decisions

- The export dialog moves to the next release.
- The note migration runs in week 1, before any new features.

## Action items

- Write the migration checklist - me - Thursday
- Ask the support team which exports customers use most - Speaker 1 - not stated
- Update the release page with the new scope - Speaker 2 - Friday

## Open questions

- Do we need a dry run of the migration on a copy of production?

## Topics

**Release scope.** The release has eleven items left. Nine are on track. The export dialog needs design work that has not started, so it moves.

**Migration.** Old notes use the previous format. A script exists but has only run on test data. See the [migration notes](https://example.com/migration) for the plan.
`

const SUMMARY_DESIGN = `## Summary

The review covered the three-column layout. The list should stay calm: one line for the title, one for time and tags. Status gets its own line only while a meeting is processing or has failed.

## Decisions

- Recording is shown as a full-width bar that cannot be hidden.
- Tags use a small color dot and the name, never a filled chip.

## Action items

- Try the list at 1024 pixels wide - me - not stated
- Write empty-state text for a new install - Speaker 1 - next week

| Part | Status |
| --- | --- |
| Sidebar | Agreed |
| Meeting list | Needs a second pass |
| Recording bar | Agreed |
`

const SUMMARY_NO_V1 = `## Sammendrag

Møtet handlet om datamodellen for tagger. Vi ble enige om én tabell for tagger og én koblingstabell.

## Beslutninger

- Fargen er valgfri og lagres som heksadesimal.
`

const SUMMARY_NO_V2 = `## Sammendrag

Møtet handlet om datamodellen for tagger og hvordan de filtreres i listen. Vi ble enige om én tabell for tagger med navn og farge, og én koblingstabell mot møter. Filtrering skjer i tjenesten, ikke i grensesnittet.

## Beslutninger

- Fargen er valgfri og lagres som heksadesimal.
- Et navn kan bare brukes én gang.

## Oppgaver

- Skrive migreringen - meg - fredag
- Sjekke at æ, ø og å sorteres riktig - Speaker 1 - ikke oppgitt

## Åpne spørsmål

- Skal en slettet tagg kunne gjenopprettes?
`

const SUMMARY_BUDGET = `## Summary

A short follow-up on the travel budget. The numbers for the spring are approved; the autumn is open until the next quarter.
`

function segments(lines: [string, string, number][]): Segment[] {
  let t = 4_000
  return lines.map(([speaker, text, seconds]) => {
    const start = t
    t += seconds * 1000
    return {
      id: 0,
      start_ms: start,
      end_ms: t - 400,
      text,
      track: speaker === 'me' ? 'mic' : 'system',
      speaker,
    }
  })
}

const SYNC_SEGMENTS = segments([
  ['me', 'Okay, let us start. The main thing today is what is left before the release.', 6],
  ['Speaker 1', 'I counted eleven items on the board. Nine of them look fine.', 5],
  ['Speaker 2', 'The export dialog is one of the two that worry me. Design has not started on it.', 7],
  ['me', 'Then I would rather move it than rush it. Does anyone disagree?', 5],
  ['Speaker 1', 'No, that makes sense. Customers mostly copy the summary anyway.', 6],
  ['Speaker 2', 'I can ask support which exports people actually use.', 4],
  ['me', 'Good. The other one is the migration of old notes.', 4],
  ['Speaker 1', 'The script works on test data. It has never seen production.', 5],
  ['Speaker 2', 'Should we do a dry run on a copy first? I am not sure we have time.', 6],
  ['me', 'Let us keep that as an open question and run the migration in week one.', 6],
  ['Speaker 1', 'Fine by me. I will update the release page by Friday.', 5],
  ['me', 'I will write the migration checklist by Thursday. Thanks, everyone.', 5],
])

const DESIGN_SEGMENTS = segments([
  ['me', 'I have put the three columns side by side. Sidebar, list, meeting.', 6],
  ['Speaker 1', 'The list feels busy. Can the tags go on the same line as the time?', 6],
  ['me', 'Yes, and status only gets a line while something is happening.', 5],
  ['Speaker 1', 'What happens to the recording bar when the window is narrow?', 5],
  ['me', 'It stays. It is the one thing that can never be hidden.', 4],
])

const NO_SEGMENTS = segments([
  ['me', 'Da starter vi. Det gjelder datamodellen for tagger.', 5],
  ['others', 'Jeg foreslår én tabell for tagger og én koblingstabell mot møtene.', 6],
  ['me', 'Enig. Skal fargen være påkrevd?', 3],
  ['others', 'Nei, valgfri. Lagre den som heksadesimal, så er det enkelt å vise.', 6],
  ['me', 'Og vi må sjekke at æ, ø og å sorteres riktig.', 4],
])

function speakers(labels: string[]): Speaker[] {
  return labels.map((label) => ({ label, display_name: null, is_me: label === 'me' }))
}

export const DEFAULT_SETTINGS: Settings = {
  default_space: 'work',
  default_engine: 'claude',
  label_speakers_default: false,
  speaker_labels_max_minutes: 180,
  audio_retention_hours: 24,
  default_language: 'en',
  transcriber: 'openvino',
  openvino_model: 'OpenVINO/whisper-large-v3-turbo-int8-ov',
  openvino_model_revision: '',
  openvino_device: 'GPU',
  whisper_model: 'large-v3-turbo',
  whisper_detect_model: '',
  whisper_models_by_language: {},
  whisper_compute_type: 'int8',
  whisper_batch_size: 8,
  ollama_url: 'http://127.0.0.1:11434',
  ollama_model: '',
  claude_model: '',
  mic_device: '',
  system_device: '',
  export_dir: '',
  logseq_graph_dir: '',
}

/** An invented Documents folder, as the service would find it. */
export const MOCK_EXPORT_DIR = 'C:\\Users\\you\\Documents\\Meeting notes'

export const DEFAULT_SUMMARY_PROMPT = `Write notes for this meeting from its transcript, in the language of the transcript.
Use only what was said.

Sections: Summary, Decisions, Action items, Open questions.
Leave out a section that has no content.`

export const DEFAULT_CODE_PROMPT = `For each topic where the code snippets below clearly relate, say where a change would be made.
Refer only to code shown. If nothing relates, answer NONE.`

export const DEVICES: AudioDevices = {
  available: true,
  reason: null,
  mic: ['Microphone (USB headset)', 'Microphone Array (built-in)'],
  system: ['Headphones (USB headset)', 'Speakers (built-in)'],
  mic_device: '',
  system_device: '',
}

export function engineStatuses(settings: Settings): EngineStatus[] {
  const ollamaModel = settings.ollama_model.trim()
  return [
    {
      name: 'ollama',
      label: 'free',
      is_local: true,
      model: ollamaModel,
      usable: false,
      reason: ollamaModel ? `Ollama is not running at ${settings.ollama_url}.` : 'No Ollama model is set (ollama_model).',
      note: null,
    },
    {
      name: 'claude',
      label: 'fast',
      is_local: false,
      model: settings.claude_model,
      usable: true,
      reason: null,
      note: 'The Claude Code sign-in is checked at the first summary.',
    },
  ]
}

export function createDb(scenario: Scenario, now = new Date()): MockDb {
  const db: MockDb = {
    revision: 1,
    meetings: [],
    tags: TAGS.map((t) => ({ ...t })),
    summaries: [],
    jobs: [],
    jobStarted: new Map(),
    settings: { ...DEFAULT_SETTINGS },
    speakersToken: false,
    words: ['Kubernetes', 'Grafana', 'OpenVINO', 'Logseq'],
    templates: [
      { id: 1, name: 'summary', kind: 'summary', prompt: DEFAULT_SUMMARY_PROMPT, is_default: true, has_default: true },
      { id: 2, name: 'code-insight', kind: 'code', prompt: DEFAULT_CODE_PROMPT, is_default: true, has_default: true },
    ],
    devices:
      scenario === 'nomic'
        ? { ...DEVICES, available: false, reason: 'No microphone was found.', mic: [], system: [] }
        : { ...DEVICES },
    recording: null,
    nextId: 100,
    exported: new Map(),
    exportFailure: null,
  }
  if (scenario === 'empty') return db

  let jobId = 1
  let summaryId = 1
  let segmentId = 1
  const add = (
    m: Omit<
      MockMeeting,
      'ended_at' | 'has_audio' | 'label_speakers' | 'labels_state' | 'labels_reason' | 'note' | 'speakers' | 'segments' | 'started_at'
    > & {
      start: Date
      note?: string
      speakers?: Speaker[]
      segments?: Segment[]
      has_audio?: boolean
    },
  ) => {
    const { start, ...rest } = m
    const labelled = (m.speakers ?? []).some((s) => s.label.startsWith('Speaker'))
    const meeting: MockMeeting = {
      ...rest,
      started_at: iso(start),
      ended_at: m.duration_ms != null ? iso(new Date(start.getTime() + m.duration_ms)) : null,
      label_speakers: labelled,
      labels_state: labelled ? 'done' : null,
      labels_reason: null,
      has_audio: m.has_audio ?? false,
      note: m.note ?? '',
      speakers: m.speakers ?? [],
      // Each meeting gets its own rows, as in the database, even where the sample lines repeat.
      segments: (m.segments ?? []).map((s) => ({ ...s, id: segmentId++ })),
    }
    db.meetings.push(meeting)
    return meeting
  }
  const job = (meetingId: number, partial: Partial<Job>): Job => {
    const j: Job = {
      id: jobId++,
      meeting_id: meetingId,
      step: 'cleanup',
      step_index: 4,
      step_count: 5,
      kind: 'process',
      with_summary: false,
      state: 'done',
      progress: 1,
      error: null,
      attempts: 1,
      engine: null,
      ...partial,
    }
    db.jobs.push(j)
    return j
  }
  const summary = (meetingId: number, body: string, engine: EngineName, created: Date) => {
    db.summaries.push({
      id: summaryId++,
      meeting_id: meetingId,
      engine,
      model: engine === 'claude' ? 'claude-sonnet' : 'qwen3:14b',
      template_id: 1,
      job_id: null,
      created_at: iso(created),
      body_markdown: body,
    })
  }

  const sync = add({
    id: 1,
    title: 'Weekly sync: release planning',
    start: at(0, 9, 0, now),
    duration_ms: 52 * MIN + 14_000,
    language: 'en',
    space: 'work',
    status: 'done',
    engine: 'claude',
    tagIds: [1, 2],
    note: '- Ask about the **dry run** before we commit to week 1\n- Export dialog: check with support\n',
    speakers: speakers(['me', 'Speaker 1', 'Speaker 2']),
    segments: SYNC_SEGMENTS,
    has_audio: true,
  })
  job(sync.id, {})
  summary(sync.id, SUMMARY_SYNC, 'claude', at(0, 10, 4, now))

  const processing = add({
    id: 2,
    title: 'Ukentlig statusmøte med drift: kapasitet og vaktliste for desember',
    start: at(0, 11, 30, now),
    duration_ms: 47 * MIN,
    language: 'no',
    space: 'work',
    status: 'processing',
    engine: 'claude',
    tagIds: [6, 1],
    has_audio: true,
  })
  const running = job(processing.id, { step: 'transcribe', step_index: 0, state: 'running', progress: 0.4 })
  db.jobStarted.set(running.id, Date.now())

  const failed = add({
    id: 3,
    title: 'Vendor demo: document search',
    start: at(0, 8, 0, now),
    duration_ms: 38 * MIN,
    language: 'en',
    space: 'work',
    status: 'failed',
    engine: 'ollama',
    tagIds: [4],
    speakers: speakers(['me', 'others']),
    segments: SYNC_SEGMENTS.slice(0, 4),
    has_audio: true,
  })
  job(failed.id, {
    step: 'summarize',
    step_index: 3,
    state: 'failed',
    progress: 0,
    attempts: 1,
    error: 'Ollama is not running at http://127.0.0.1:11434.',
  })

  const design = add({
    id: 4,
    title:
      'Design review: the meeting list, the recording bar and how processing status is shown when the window is narrow',
    start: at(1, 14, 0, now),
    duration_ms: 1 * HOUR + 12 * MIN,
    language: 'en',
    space: 'work',
    status: 'done',
    engine: 'claude',
    tagIds: [3, 1, 2, 5, 7, 9],
    speakers: speakers(['me', 'Speaker 1']),
    segments: DESIGN_SEGMENTS,
  })
  job(design.id, {})
  summary(design.id, SUMMARY_DESIGN, 'claude', at(1, 15, 30, now))

  const personal = add({
    id: 5,
    title: 'Kaffeprat om flytting',
    start: at(1, 10, 15, now),
    duration_ms: 24 * MIN,
    language: 'no',
    space: 'personal',
    status: 'done',
    engine: 'ollama',
    tagIds: [],
    speakers: speakers(['me', 'others']),
    segments: NO_SEGMENTS.slice(0, 2),
  })
  job(personal.id, {})
  summary(personal.id, 'Kort prat om flyttingen i januar. Ingen beslutninger.', 'ollama', at(1, 10, 50, now))

  const arch = add({
    id: 6,
    title: 'Arkitekturmøte: datamodell for tagger',
    start: at(3, 13, 0, now),
    duration_ms: 41 * MIN,
    language: 'no',
    space: 'work',
    status: 'done',
    engine: 'claude',
    tagIds: [5],
    speakers: speakers(['me', 'others']),
    segments: NO_SEGMENTS,
    note: 'Husk å sjekke sortering av æ, ø og å.',
  })
  job(arch.id, { kind: 'redo', step: 'summarize', step_index: 3 })
  summary(arch.id, SUMMARY_NO_V1, 'ollama', at(3, 14, 0, now))
  summary(arch.id, SUMMARY_NO_V2, 'claude', at(2, 9, 0, now))

  const queued = add({
    id: 7,
    title: 'Quarterly planning',
    start: at(8, 9, 0, now),
    duration_ms: 1 * HOUR + 31 * MIN,
    language: null,
    space: 'work',
    status: 'queued',
    engine: 'claude',
    tagIds: [2],
    has_audio: true,
  })
  job(queued.id, { step: 'transcribe', step_index: 0, state: 'queued', progress: 0 })

  const budget = add({
    id: 8,
    title: 'Budget follow-up',
    start: at(40, 15, 0, now),
    duration_ms: 18 * MIN,
    language: 'en',
    space: 'personal',
    status: 'done',
    engine: 'claude',
    tagIds: [9],
    speakers: speakers(['me', 'others']),
    segments: SYNC_SEGMENTS.slice(0, 3),
  })
  summary(budget.id, SUMMARY_BUDGET, 'claude', at(40, 15, 30, now))
  job(budget.id, {
    kind: 'redo',
    step: 'summarize',
    step_index: 3,
    state: 'failed',
    progress: 0,
    engine: 'ollama',
    error: 'No Ollama model is set (ollama_model).',
  })

  if (scenario === 'recording') {
    const live = add({
      id: 9,
      title: 'Standup',
      start: new Date(now.getTime() - 14 * MIN - 32_000),
      duration_ms: null,
      language: null,
      space: 'work',
      status: 'recording',
      engine: 'claude',
      tagIds: [1],
      note: 'Blocked on the migration review.\n\n',
    })
    db.recording = {
      meetingId: live.id,
      state: 'recording',
      startedAt: Date.now() - 14 * MIN - 32_000,
      pausedMs: 0,
      pausedAt: null,
    }
  }
  return db
}
