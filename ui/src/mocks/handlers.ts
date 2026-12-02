import { http, HttpResponse, type JsonBodyType } from 'msw'
import type { Job, Meeting, MeetingDetail, RecordingStatus, SearchHit, SearchMeeting, SearchRequest, Settings, Tag } from '../api/types'
import { matchSpans, parsePhrases, type Phrase, type TextPart } from '../lib/search'
import { engineStatuses, type MockDb, type MockMeeting } from './data'

const STEPS = ['transcribe', 'label', 'merge', 'summarize', 'cleanup']
/** How long a mock step takes, so progress visibly moves. */
const STEP_MS = 20_000
const REDO_MS = 4_000
const SPEAKER_MODEL = 'pyannote/speaker-diarization-community-1'

const problem = (status: number, detail: string) => HttpResponse.json({ detail }, { status })
const json = (body: JsonBodyType, status = 200) => HttpResponse.json(body, { status })
const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, 'Z')

const HITS_PER_MEETING = 5

const SNIPPET_CHARS = 180

/** Every phrase is in the text: the service's FTS5 query. */
function matches(text: string, phrases: readonly Phrase[]): boolean {
  return phrases.every((phrase) => matchSpans(text, [phrase]).length > 0)
}

/** The service's snippet line: the first matching line without Markdown marks, links keeping their
 * address, or all lines in one when none matches by itself. */
function plainLine(markdown: string, phrases: readonly Phrase[]): string {
  const lines = markdown
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/\[([^\]]*)\]\(([^)]*)\)/g, '$1 ($2)')
        .replace(/^\s*(?:#+|>|[-*+]|\d+[.)])\s+/, '')
        .replace(/[*`]+/g, '')
        .split(/\s+/)
        .filter(Boolean)
        .join(' '),
    )
    .filter(Boolean)
  return lines.find((line) => matchSpans(line, phrases).length > 0) ?? lines.join(' ')
}

/** The service's snippet: a window around the first match, cut at spaces. */
function snippet(raw: string, phrases: readonly Phrase[]): TextPart[] {
  const text = raw.split(/\s+/).filter(Boolean).join(' ')
  const spans = matchSpans(text, phrases)
  const first = spans[0]
  let start = 0
  let end = text.length
  if (text.length > SNIPPET_CHARS) {
    const from = first?.[0] ?? 0
    start = Math.max(0, from - Math.floor(SNIPPET_CHARS / 3))
    if (start > 0) {
      const space = text.indexOf(' ', start)
      if (space >= 0 && space < from) start = space + 1
    }
    end = Math.min(text.length, start + SNIPPET_CHARS)
    if (end < text.length) {
      const space = text.lastIndexOf(' ', end - 1)
      if (space >= start && space > (first?.[1] ?? start)) end = space
    }
  }
  const parts: TextPart[] = start > 0 ? [{ text: '…', match: false }] : []
  let position = start
  for (const [a, b] of spans) {
    if (b <= start || a >= end) continue
    if (a > position) parts.push({ text: text.slice(position, a), match: false })
    parts.push({ text: text.slice(Math.max(a, start), Math.min(b, end)), match: true })
    position = Math.min(b, end)
  }
  if (position < end) parts.push({ text: text.slice(position, end), match: false })
  if (end < text.length) parts.push({ text: '…', match: false })
  return parts.reduce<TextPart[]>((merged, part) => {
    const last = merged.at(-1)
    if (last && !last.match && !part.match) last.text += part.text
    else merged.push({ ...part })
    return merged
  }, [])
}

export function createHandlers(db: MockDb, baseUrl: string, token: string) {
  const url = (path: string) => `${baseUrl}${path}`

  const authorized = (request: Request) => request.headers.get('authorization') === `Bearer ${token}`

  const tagOut = (tag: { id: number; name: string; color: string | null }): Tag => ({
    ...tag,
    meeting_count: db.meetings.filter((m) => m.tagIds.includes(tag.id)).length,
  })

  const latestJob = (id: number): Job | null => db.jobs.filter((j) => j.meeting_id === id).at(-1) ?? null

  const meetingOut = (m: MockMeeting): Meeting => ({
    id: m.id,
    title: m.title,
    started_at: m.started_at,
    ended_at: m.ended_at,
    duration_ms: m.duration_ms,
    language: m.language,
    space: m.space,
    status: m.status,
    engine: m.engine,
    label_speakers: m.label_speakers,
    labels_state: m.labels_state,
    labels_reason: m.labels_reason,
    label_speakers_editable: labelsEditable(m),
    has_audio: m.has_audio,
    audio_delete_after: null,
    audio_deleted_at: null,
    tags: db.tags
      .filter((t) => m.tagIds.includes(t.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(tagOut),
    job: latestJob(m.id),
  })

  // The service's rule: until processing reaches the label step.
  const labelsEditable = (m: MockMeeting) => {
    if (m.status === 'recording') return true
    const job = latestJob(m.id)
    if (!job) return m.status !== 'done'
    if (job.kind !== 'process' || job.state === 'done') return false
    return job.step === 'transcribe' || (job.step === 'label' && job.state !== 'running')
  }

  const speakersStatus = () => ({
    usable: db.speakersToken,
    reason: db.speakersToken ? null : 'No Hugging Face token is set. Set one in Settings or with `meetingnotes speakers set-token`.',
    installed: true,
    token_set: db.speakersToken,
    models_present: false,
    model: SPEAKER_MODEL,
    model_pages: [`https://huggingface.co/${SPEAKER_MODEL}`],
    token_page: 'https://huggingface.co/settings/tokens',
    note: null,
  })

  const find = (id: unknown) => db.meetings.find((m) => m.id === Number(id))

  const bump = () => {
    db.revision += 1
  }

  const recordingStatus = (): RecordingStatus => {
    const rec = db.recording
    if (!rec) {
      return { active: false, meeting_id: null, state: 'idle', elapsed_ms: 0, mic_active: false, system_active: false }
    }
    const now = rec.pausedAt ?? Date.now()
    return {
      active: true,
      meeting_id: rec.meetingId,
      state: rec.state,
      elapsed_ms: now - rec.startedAt - rec.pausedMs,
      mic_active: rec.state === 'recording',
      system_active: rec.state === 'recording' && !rec.systemSilent,
    }
  }

  /** Moves running mock jobs along: process jobs loop through their steps, redo jobs finish. */
  const advanceJobs = () => {
    for (const job of db.jobs) {
      if (job.state !== 'running') continue
      const started = db.jobStarted.get(job.id) ?? Date.now()
      db.jobStarted.set(job.id, started)
      const elapsed = Date.now() - started
      if (job.kind === 'redo' || job.kind === 'label') {
        job.progress = Math.min(0.95, elapsed / REDO_MS)
        if (elapsed >= REDO_MS) {
          if (job.kind === 'label') finishLabels(job)
          else finishRedo(job)
        }
        continue
      }
      // Keeps a processing meeting processing, so mock mode always has one to look at.
      const index = Math.floor(elapsed / STEP_MS) % 2
      job.step_index = index
      job.step = STEPS[index] ?? 'transcribe'
      job.progress = (elapsed % STEP_MS) / STEP_MS
    }
  }

  const finishRedo = (job: Job) => {
    const meeting = find(job.meeting_id)
    job.state = 'done'
    job.progress = 1
    if (!meeting) return
    const engine = job.engine ?? meeting.engine
    if (engine === 'ollama' && !db.settings.ollama_model.trim()) {
      job.state = 'failed'
      job.error = 'No Ollama model is set (ollama_model).'
    } else {
      const previous = db.summaries.filter((s) => s.meeting_id === meeting.id).at(-1)
      db.summaries.push({
        id: Math.max(0, ...db.summaries.map((s) => s.id)) + 1,
        meeting_id: meeting.id,
        engine,
        model: engine === 'claude' ? 'claude-sonnet' : db.settings.ollama_model,
        template_id: 1,
        job_id: job.id,
        created_at: iso(new Date()),
        body_markdown: `${previous?.body_markdown ?? '## Summary\n'}\n_Redone with the ${engine === 'claude' ? 'fast' : 'free'} engine._\n`,
      })
    }
    bump()
  }

  /** Mock labelling: computer-audio lines take turns between two voices. */
  const finishLabels = (job: Job) => {
    const meeting = find(job.meeting_id)
    if (!meeting) return
    let turn = 0
    for (const segment of meeting.segments) {
      if (segment.track !== 'system') continue
      segment.speaker = `Speaker ${(turn++ % 2) + 1}`
    }
    for (const label of ['Speaker 1', 'Speaker 2']) {
      if (!meeting.speakers.some((s) => s.label === label)) meeting.speakers.push({ label, display_name: null, is_me: false })
    }
    meeting.status = 'done'
    meeting.label_speakers = true
    meeting.labels_state = 'done'
    meeting.labels_reason = null
    if (job.with_summary) {
      finishRedo(job)
      return
    }
    job.state = 'done'
    job.progress = 1
    bump()
  }

  const newJob = (meetingId: number, partial: Partial<Job>): Job => {
    const job: Job = {
      id: Math.max(0, ...db.jobs.map((j) => j.id)) + 1,
      meeting_id: meetingId,
      step: 'transcribe',
      step_index: 0,
      step_count: STEPS.length,
      kind: 'process',
      with_summary: false,
      state: 'running',
      progress: 0,
      error: null,
      attempts: 0,
      engine: null,
      ...partial,
    }
    db.jobs.push(job)
    db.jobStarted.set(job.id, Date.now())
    return job
  }

  return [
    http.all(url('/*'), ({ request }) => {
      if (!authorized(request)) return problem(401, 'unauthorized')
      return undefined
    }),

    http.get(url('/health'), () => json({ status: 'ok', recording: db.recording != null, worker: true })),

    http.get(url('/events/state'), () => {
      advanceJobs()
      const jobs = db.jobs
        .filter((j) => j.state === 'running' || j.state === 'queued')
        .sort((a, b) => (a.state === b.state ? 0 : a.state === 'running' ? -1 : 1))
      return json({ revision: db.revision, recording: recordingStatus(), jobs, worker: true })
    }),

    http.get(url('/meetings'), ({ request }) => {
      const params = new URL(request.url).searchParams
      const space = params.get('space')
      const tagId = params.get('tag_id')
      const from = params.get('from')
      const to = params.get('to')
      const found = db.meetings
        .filter((m) => !space || m.space === space)
        .filter((m) => !tagId || m.tagIds.includes(Number(tagId)))
        .filter((m) => !from || Date.parse(m.started_at) >= Date.parse(from))
        .filter((m) => !to || Date.parse(m.started_at) < Date.parse(to))
        .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
      return json(found.map(meetingOut))
    }),

    http.post(url('/search'), async ({ request }) => {
      const body = (await request.json()) as SearchRequest
      const phrases = parsePhrases(body.q)
      const terms = [...new Set(phrases.flat())]
      const { limit, offset } = body
      if (phrases.length === 0) return json({ terms, meetings: [], total: 0, next_offset: null })
      const found: SearchMeeting[] = []
      const ordered = db.meetings
        .filter((m) => !body.space || m.space === body.space)
        .filter((m) => body.tag_id == null || m.tagIds.includes(body.tag_id))
        .filter((m) => !body.status || m.status === body.status)
        .filter((m) => !body.from || Date.parse(m.started_at) >= Date.parse(body.from))
        .filter((m) => !body.to || Date.parse(m.started_at) < Date.parse(body.to))
        .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
      for (const m of ordered) {
        const hits: SearchHit[] = []
        const none = { segment_id: null, start_ms: null, speaker: null }
        if (matches(m.note, phrases)) {
          hits.push({ source: 'note', snippet: snippet(plainLine(m.note, phrases), phrases), ...none })
        }
        const summary = db.summaries.filter((x) => x.meeting_id === m.id).at(-1)
        if (summary && matches(summary.body_markdown, phrases)) {
          hits.push({ source: 'summary', snippet: snippet(plainLine(summary.body_markdown, phrases), phrases), ...none })
        }
        for (const segment of m.segments) {
          if (!matches(segment.text, phrases)) continue
          const speaker = m.speakers.find((x) => x.label === segment.speaker)?.display_name ?? segment.speaker
          hits.push({ source: 'transcript', snippet: snippet(segment.text, phrases), segment_id: segment.id, start_ms: segment.start_ms, speaker })
        }
        if (hits.length > 0) found.push({ meeting: meetingOut(m), hits: hits.slice(0, HITS_PER_MEETING), hit_count: hits.length })
      }
      const page = found.slice(offset, offset + limit)
      const end = offset + page.length
      return json({ terms, meetings: page, total: found.length, next_offset: end < found.length ? end : null })
    }),

    http.get(url('/meetings/:id'), ({ params }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      const summary = db.summaries.filter((s) => s.meeting_id === m.id).at(-1) ?? null
      const detail: MeetingDetail = {
        meeting: meetingOut(m),
        summary,
        note: m.note,
        timings: [],
        total_seconds: 0,
        speakers: m.speakers,
      }
      return json(detail)
    }),

    http.patch(url('/meetings/:id'), async ({ params, request }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      const body = (await request.json()) as Partial<Pick<MockMeeting, 'title' | 'space' | 'engine' | 'started_at' | 'label_speakers'>>
      if (body.label_speakers !== undefined) {
        if (!labelsEditable(m)) return problem(409, `meeting ${m.id} is past the label step; add speaker labels instead`)
        m.label_speakers = body.label_speakers
      }
      if (body.title !== undefined) {
        if (!body.title.trim()) return json({ detail: [{ loc: ['body', 'title'], msg: 'String should have at least 1 character', type: 'string_too_short' }] }, 422)
        m.title = body.title.trim()
      }
      if (body.space !== undefined) m.space = body.space
      if (body.engine !== undefined) m.engine = body.engine
      if (body.started_at !== undefined) {
        const shift = Date.parse(body.started_at) - Date.parse(m.started_at)
        m.started_at = iso(new Date(body.started_at))
        if (m.ended_at) m.ended_at = iso(new Date(Date.parse(m.ended_at) + shift))
      }
      bump()
      return json(meetingOut(m))
    }),

    http.delete(url('/meetings/:id'), ({ params }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      if (m.status === 'recording') return problem(409, `meeting ${m.id} is recording; stop it first`)
      if (latestJob(m.id)?.state === 'running') return problem(409, `meeting ${m.id} is being processed; try again when it is done`)
      db.meetings = db.meetings.filter((x) => x.id !== m.id)
      bump()
      return new HttpResponse(null, { status: 204 })
    }),

    http.post(url('/meetings/:id/retry'), ({ params }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      const last = latestJob(m.id)
      if (last?.state !== 'failed') return problem(409, `meeting ${m.id} has no failed job`)
      const job = newJob(m.id, {
        kind: last.kind,
        with_summary: last.with_summary,
        step: last.step,
        step_index: last.step_index,
        step_count: last.step_count,
        engine: last.engine,
      })
      if (last.kind === 'process') m.status = 'processing'
      bump()
      return json(job)
    }),

    http.put(url('/meetings/:id/note'), async ({ params, request }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      const body = (await request.json()) as { body_markdown: string }
      m.note = body.body_markdown
      return json({ meeting_id: m.id, saved: true })
    }),

    http.put(url('/meetings/:id/tags/:tagId'), ({ params }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      const tagId = Number(params.tagId)
      if (!db.tags.some((t) => t.id === tagId)) return problem(404, `tag ${tagId} not found`)
      if (!m.tagIds.includes(tagId)) m.tagIds.push(tagId)
      bump()
      return json(meetingOut(m).tags)
    }),

    http.delete(url('/meetings/:id/tags/:tagId'), ({ params }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      m.tagIds = m.tagIds.filter((t) => t !== Number(params.tagId))
      bump()
      return json(meetingOut(m).tags)
    }),

    http.get(url('/meetings/:id/summary'), ({ params }) => {
      const s = db.summaries.filter((x) => x.meeting_id === Number(params.id)).at(-1)
      return s ? json(s) : problem(404, `meeting ${String(params.id)} has no summary yet`)
    }),

    http.get(url('/meetings/:id/summaries'), ({ params }) => {
      const versions = db.summaries
        .filter((s) => s.meeting_id === Number(params.id))
        .reverse()
        .map((s) => ({
          id: s.id,
          meeting_id: s.meeting_id,
          engine: s.engine,
          model: s.model,
          template_id: s.template_id,
          job_id: s.job_id,
          created_at: s.created_at,
        }))
      return json(versions)
    }),

    http.get(url('/meetings/:id/summaries/:sid'), ({ params }) => {
      const s = db.summaries.find((x) => x.meeting_id === Number(params.id) && x.id === Number(params.sid))
      return s ? json(s) : problem(404, `summary ${String(params.sid)} not found`)
    }),

    http.post(url('/meetings/:id/summaries'), async ({ params, request }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      // Same rule as the service: after a done job or a failed redo; a failed first run needs Retry.
      const last = latestJob(m.id)
      const failedRedo = last?.state === 'failed' && last.kind === 'redo'
      if (!last || (last.state !== 'done' && !failedRedo)) {
        const state = last?.state ?? 'not started'
        const hint = state === 'failed' ? '; retry it first' : ''
        return problem(409, `meeting ${m.id} can be summarized again once processing is done (it is ${state}${hint})`)
      }
      if (m.segments.length === 0) return problem(409, `meeting ${m.id} has no transcript to summarize`)
      const body = (await request.json().catch(() => null)) as { engine?: 'ollama' | 'claude' | null } | null
      const job = newJob(m.id, { kind: 'redo', step: 'summarize', step_index: 3, engine: body?.engine ?? null })
      bump()
      return json(job, 202)
    }),

    http.get(url('/meetings/:id/transcript'), ({ params }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      const name = (label: string | null) =>
        m.speakers.find((s) => s.label === label)?.display_name ?? label
      const segments = m.segments.map((s) => ({ ...s, speaker: name(s.speaker) }))
      return json({ segments, text: segments.map((s) => `${s.speaker ?? ''}: ${s.text}`).join('\n'), speakers: m.speakers })
    }),

    http.put(url('/meetings/:id/speakers/:label'), async ({ params, request }) => {
      const m = find(params.id)
      const speaker = m?.speakers.find((s) => s.label === params.label)
      if (!speaker) return problem(404, `meeting ${String(params.id)} has no such speaker`)
      const body = (await request.json()) as { display_name: string | null }
      speaker.display_name = body.display_name?.trim() ? body.display_name.trim() : null
      return json(speaker)
    }),

    http.post(url('/meetings/:id/speaker-labels'), async ({ params, request }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      const body = (await request.json().catch(() => null)) as { with_summary?: boolean } | null
      const last = latestJob(m.id)
      if (m.status !== 'done' || last?.state === 'running' || last?.state === 'queued')
        return problem(409, `meeting ${m.id} is not processed yet`)
      if (!m.has_audio) return problem(409, `meeting ${m.id}: the audio was deleted, so speaker labels can no longer be added`)
      const withSummary = body?.with_summary ?? false
      const job = newJob(m.id, { kind: 'label', step: 'label', with_summary: withSummary, step_count: withSummary ? 3 : 2 })
      m.status = 'queued'
      bump()
      return json(job, 202)
    }),

    http.delete(url('/meetings/:id/speaker-labels'), ({ params }) => {
      const m = find(params.id)
      if (!m) return problem(404, `meeting ${String(params.id)} not found`)
      const last = latestJob(m.id)
      if (last?.state === 'running' || last?.state === 'queued') return problem(409, `meeting ${m.id} has a job running`)
      for (const segment of m.segments) {
        if (segment.track === 'system') segment.speaker = 'others'
      }
      m.speakers = m.speakers.filter((s) => !s.label.startsWith('Speaker'))
      if (!m.speakers.some((s) => s.label === 'others')) m.speakers.push({ label: 'others', display_name: null, is_me: false })
      m.label_speakers = false
      m.labels_state = null
      m.labels_reason = null
      bump()
      return json(meetingOut(m))
    }),

    http.get(url('/speakers'), () => json(speakersStatus())),

    http.put(url('/speakers/token'), async ({ request }) => {
      const body = (await request.json()) as { token?: string }
      if (!/^hf_[A-Za-z0-9]{8,250}$/.test(body.token ?? ''))
        return json({ detail: [{ loc: ['body', 'token'], msg: 'Value error, a Hugging Face token starts with hf_', type: 'value_error' }] }, 422)
      db.speakersToken = true
      return json(speakersStatus())
    }),

    http.delete(url('/speakers/token'), () => {
      db.speakersToken = false
      return json(speakersStatus())
    }),

    http.get(url('/tags'), () => json([...db.tags].sort((a, b) => a.name.localeCompare(b.name)).map(tagOut))),

    http.post(url('/tags'), async ({ request }) => {
      const body = (await request.json()) as { name: string; color: string | null }
      const name = body.name.trim()
      if (db.tags.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
        return problem(409, 'a tag with that name exists already')
      }
      const tag = { id: db.nextId++, name, color: body.color?.toLowerCase() ?? null }
      db.tags.push(tag)
      bump()
      return json(tagOut(tag), 201)
    }),

    http.patch(url('/tags/:id'), async ({ params, request }) => {
      const tag = db.tags.find((t) => t.id === Number(params.id))
      if (!tag) return problem(404, `tag ${String(params.id)} not found`)
      const body = (await request.json()) as { name?: string; color?: string | null }
      if (body.name !== undefined) tag.name = body.name.trim()
      if (body.color !== undefined) tag.color = body.color
      bump()
      return json(tagOut(tag))
    }),

    http.delete(url('/tags/:id'), ({ params }) => {
      const id = Number(params.id)
      db.tags = db.tags.filter((t) => t.id !== id)
      for (const m of db.meetings) m.tagIds = m.tagIds.filter((t) => t !== id)
      bump()
      return new HttpResponse(null, { status: 204 })
    }),

    http.get(url('/settings'), () => json(db.settings)),

    http.patch(url('/settings'), async ({ request }) => {
      const body = (await request.json()) as Partial<Settings>
      db.settings = { ...db.settings, ...body }
      return json(db.settings)
    }),

    http.get(url('/settings/devices'), () =>
      json({ ...db.devices, mic_device: db.settings.mic_device, system_device: db.settings.system_device }),
    ),

    http.get(url('/engines'), () => json(engineStatuses(db.settings))),

    http.get(url('/words'), () => json({ words: db.words })),

    http.put(url('/words'), async ({ request }) => {
      const body = (await request.json()) as { words: string[] }
      db.words = [...new Set(body.words.map((w) => w.trim()).filter(Boolean))]
      return json({ words: db.words })
    }),

    http.get(url('/templates'), () => json(db.templates)),

    http.patch(url('/templates/:id'), async ({ params, request }) => {
      const t = db.templates.find((x) => x.id === Number(params.id))
      if (!t) return problem(404, `template ${String(params.id)} not found`)
      const body = (await request.json()) as { prompt: string }
      t.prompt = body.prompt
      t.is_default = false
      return json(t)
    }),

    http.post(url('/templates/:id/reset'), ({ params }) => {
      const t = db.templates.find((x) => x.id === Number(params.id))
      if (!t) return problem(404, `template ${String(params.id)} not found`)
      t.is_default = true
      return json(t)
    }),

    http.post(url('/recording/start'), async ({ request }) => {
      if (db.recording) return problem(409, `meeting ${db.recording.meetingId} is already recording`)
      const body = (await request.json().catch(() => null)) as {
        title?: string | null
        space?: 'work' | 'personal' | null
        engine?: 'ollama' | 'claude' | null
        label_speakers?: boolean | null
      } | null
      const id = db.nextId++
      const now = new Date()
      db.meetings.push({
        id,
        title: body?.title?.trim() ? body.title.trim() : `Meeting ${now.toLocaleDateString('en-GB')} ${now.toTimeString().slice(0, 5)}`,
        started_at: iso(now),
        ended_at: null,
        duration_ms: null,
        language: null,
        space: body?.space ?? db.settings.default_space,
        status: 'recording',
        engine: body?.engine ?? db.settings.default_engine,
        label_speakers: body?.label_speakers ?? db.settings.label_speakers_default,
        labels_state: null,
        labels_reason: null,
        has_audio: true,
        tagIds: [],
        note: '',
        speakers: [],
        segments: [],
      })
      db.recording = { meetingId: id, state: 'recording', startedAt: Date.now(), pausedMs: 0, pausedAt: null }
      bump()
      return json(recordingStatus())
    }),

    http.post(url('/recording/pause'), () => {
      const rec = db.recording
      if (!rec) return problem(409, 'no recording is running')
      if (rec.state === 'paused') return problem(409, 'the recording is paused already')
      rec.state = 'paused'
      rec.pausedAt = Date.now()
      return json(recordingStatus())
    }),

    http.post(url('/recording/resume'), () => {
      const rec = db.recording
      if (!rec) return problem(409, 'no recording is running')
      if (rec.state !== 'paused' || rec.pausedAt == null) return problem(409, 'the recording is not paused')
      rec.pausedMs += Date.now() - rec.pausedAt
      rec.pausedAt = null
      rec.state = 'recording'
      return json(recordingStatus())
    }),

    http.post(url('/recording/stop'), () => {
      const rec = db.recording
      if (!rec) return problem(409, 'no recording is running')
      const m = find(rec.meetingId)
      const elapsed = recordingStatus().elapsed_ms
      db.recording = null
      if (!m) return problem(404, 'meeting not found')
      m.status = 'processing'
      m.duration_ms = elapsed
      m.ended_at = iso(new Date())
      const job = newJob(m.id, {})
      bump()
      return json({ meeting: meetingOut(m), job })
    }),

    http.get(url('/recording/status'), () => json(recordingStatus())),
  ]
}
