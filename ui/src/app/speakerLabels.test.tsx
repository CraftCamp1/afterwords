import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { QueryClient } from '@tanstack/react-query'
import { resetClient } from '../api/client'
import type { Scenario } from '../mocks/data'
import { createMockServer } from '../mocks/node'
import { App } from './App'
import { Providers } from './Providers'
import { createQueryClient } from './queryClient'

let stop: (() => void) | null = null

afterEach(() => {
  stop?.()
  stop = null
  window.location.hash = ''
  localStorage.clear()
  vi.unstubAllGlobals()
})

function renderApp(scenario: Scenario = 'default', hash = '#/') {
  const { server, db } = createMockServer(scenario)
  server.listen({ onUnhandledFrame: 'error' })
  resetClient()
  window.location.hash = hash
  const client = createQueryClient()
  const view = render(
    <Providers client={client}>
      <App />
    </Providers>,
  )
  stop = () => {
    view.unmount()
    client.clear()
    server.close()
  }
  return { db, client, user: userEvent.setup() }
}

const TOKEN = 'hf_testtokenvalue123'

const cachedMutations = (client: QueryClient) =>
  JSON.stringify(client.getMutationCache().getAll().map((m) => m.state))

describe('speaker labels', () => {
  it('turns labels on for a queued meeting from its header', async () => {
    const { user, db } = renderApp('default', '#/meetings/7')
    await user.click(await screen.findByRole('checkbox', { name: 'Label speakers' }))
    await waitFor(() => expect(db.meetings.find((m) => m.id === 7)?.label_speakers).toBe(true))
  })

  it('adds labels to a processed meeting while its audio is kept, with a new summary', async () => {
    const { user, db } = renderApp('default', '#/meetings/5')
    const meeting = db.meetings.find((m) => m.id === 5)
    if (!meeting) throw new Error('no meeting')
    meeting.has_audio = true
    await user.click(await screen.findByRole('button', { name: 'Add speaker labels' }))
    const dialog = screen.getByRole('dialog', { name: 'Add speaker labels?' })
    expect(within(dialog).getByRole('checkbox', { name: /Also write the summary again/ })).toBeChecked()
    const people = within(dialog).getByRole('spinbutton', { name: 'People in the call besides you' })
    await user.type(people, '0')
    expect(within(dialog).getByRole('button', { name: 'Add labels' })).toBeDisabled()
    await user.clear(people)
    await user.type(people, '3')
    await user.click(within(dialog).getByRole('button', { name: 'Add labels' }))
    await waitFor(() => expect(db.jobs.filter((j) => j.meeting_id === 5).at(-1)).toMatchObject({ kind: 'label', with_summary: true }))
    expect(meeting.status).toBe('queued')
    expect(meeting.other_voices).toBe(3)
  })

  it('asks how many are in the room before labelling', async () => {
    const { user, db } = renderApp('default', '#/meetings/7')
    expect(await screen.findByRole('checkbox', { name: 'Label speakers' })).not.toBeChecked()
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Label speakers' }))
    const room = await screen.findByRole('spinbutton', { name: 'People in the room besides you' })
    await user.type(room, '1')
    await user.tab()
    const meeting = () => db.meetings.find((m) => m.id === 7)
    await waitFor(() => expect(meeting()?.room_voices).toBe(1))
    await user.clear(room)
    await user.tab()
    await waitFor(() => expect(meeting()?.room_voices).toBeNull())
  })

  it('takes nobody else in the room as an answer', async () => {
    const { user, db } = renderApp('default', '#/meetings/5')
    const meeting = db.meetings.find((m) => m.id === 5)
    if (!meeting) throw new Error('no meeting')
    meeting.has_audio = true
    await user.click(await screen.findByRole('button', { name: 'Add speaker labels' }))
    await user.type(screen.getByRole('spinbutton', { name: 'People in the room besides you' }), '0')
    await user.click(screen.getByRole('button', { name: 'Add labels' }))
    await waitFor(() => expect(meeting.room_voices).toBe(0))
  })

  it('corrects which voice in the room is the user', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    const meeting = db.meetings.find((m) => m.id === 1)
    if (!meeting) throw new Error('no meeting')
    const mic = meeting.segments.filter((s) => s.track === 'mic')
    mic.forEach((s) => (s.speaker = 'Speaker 8'))
    meeting.speakers.push({ label: 'Speaker 8', display_name: null, is_me: false, added: false, on_mic: true })
    await user.click(await screen.findByRole('button', { name: 'Speaker 8 is me' }))
    await waitFor(() => expect(mic.every((s) => s.speaker === 'me')).toBe(true))
    // Voices of the call are never offered.
    expect(screen.queryByRole('button', { name: 'Speaker 1 is me' })).not.toBeInTheDocument()
  })

  it('plays a clip of a speaker while the audio is kept', async () => {
    const started: number[] = []
    class FakeAudioContext {
      destination = {}
      decodeAudioData = (data: ArrayBuffer) => Promise.resolve({ length: data.byteLength })
      createBufferSource = () => ({ buffer: null as unknown, onended: null, connect: () => undefined, stop: () => undefined, start: () => started.push(1) })
    }
    vi.stubGlobal('AudioContext', FakeAudioContext)
    const { user, db } = renderApp('default', '#/meetings/1')
    await user.click(await screen.findByRole('button', { name: 'Play a clip of Speaker 1' }))
    await waitFor(() => expect(started).toHaveLength(1))
    expect(db.clipsPlayed).toEqual(['Speaker 1'])
    await user.click(screen.getByRole('button', { name: 'Stop the clip of Speaker 1' }))
    expect(await screen.findByRole('button', { name: 'Play a clip of Speaker 1' })).toBeInTheDocument()
  })

  it('says labels can no longer be added once the audio is deleted', async () => {
    renderApp('default', '#/meetings/5')
    expect(await screen.findByText('Labels can no longer be added: the audio was deleted.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add speaker labels' })).not.toBeInTheDocument()
  })

  it('removes labels only after confirmation', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    expect(await screen.findByText('Speakers labelled')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Label speakers again' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Remove labels' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove the speaker labels?' })
    expect(db.meetings.find((m) => m.id === 1)?.labels_state).toBe('done')
    await user.click(within(dialog).getByRole('button', { name: 'Remove labels' }))
    await waitFor(() => {
      const meeting = db.meetings.find((m) => m.id === 1)
      expect(meeting?.labels_state).toBeNull()
      expect(meeting?.segments.filter((s) => s.track === 'system').every((s) => s.speaker === 'others')).toBe(true)
    })
  })

  it('says once that the built-in models are downloaded, and not after', async () => {
    const { user, db } = renderApp('default', '#/meetings/5')
    const meeting = db.meetings.find((m) => m.id === 5)
    if (!meeting) throw new Error('no meeting')
    meeting.has_audio = true
    await user.click(await screen.findByRole('button', { name: 'Add speaker labels' }))
    const dialog = screen.getByRole('dialog', { name: 'Add speaker labels?' })
    expect(within(dialog).getByText(/about 33 MB of speaker models is downloaded once from GitHub. The audio stays on this PC./)).toBeInTheDocument()
    stop?.()
    const next = renderApp('default', '#/meetings/5')
    next.db.speakerModelsPresent = true
    const again = next.db.meetings.find((m) => m.id === 5)
    if (again) again.has_audio = true
    await next.user.click(await screen.findByRole('button', { name: 'Add speaker labels' }))
    const plain = screen.getByRole('dialog', { name: 'Add speaker labels?' })
    expect(within(plain).queryByText(/downloaded once/)).not.toBeInTheDocument()
  })

  it('uses the built-in model by default and asks for a token only for pyannote', async () => {
    const { user, db } = renderApp('default', '#/settings/speakers')
    const section = await screen.findByRole('region', { name: 'Speaker labels' })
    expect(await within(section).findByRole('radio', { name: 'Built in (no account)' })).toBeChecked()
    expect(await within(section).findByText(/about 33 MB, from GitHub/)).toBeInTheDocument()
    expect(within(section).queryByLabelText('Hugging Face token')).not.toBeInTheDocument()
    const advanced = within(section).getByText('Advanced').closest('details')
    expect(advanced).not.toHaveAttribute('open')
    await user.click(within(section).getByText('Advanced'))
    await user.click(within(section).getByRole('radio', { name: 'pyannote (needs a Hugging Face account)' }))
    expect(await within(section).findByLabelText('Hugging Face token')).toBeInTheDocument()
    expect(db.settings.speaker_backend).toBe('pyannote')
    expect(advanced).toHaveAttribute('open')
    await user.click(within(section).getByRole('radio', { name: 'Built in (no account)' }))
    await waitFor(() => expect(db.settings.speaker_backend).toBe('sherpa-onnx'))
    expect(advanced).toHaveAttribute('open')
  })

  it('saves the token write-only and never shows it again', async () => {
    const { user, db, client } = renderApp('default', '#/settings/speakers')
    db.settings.speaker_backend = 'pyannote'
    const section = await screen.findByRole('region', { name: 'Speaker labels' })
    await within(section).findByText(/No Hugging Face token is set/)
    expect(within(section).getByText(/huggingface\.co\/pyannote\/speaker-diarization-community-1/)).toBeInTheDocument()
    const input = within(section).getByLabelText('Hugging Face token')
    expect(input).toHaveAttribute('type', 'password')
    await user.type(input, TOKEN)
    await user.click(within(section).getByRole('button', { name: 'Save token' }))
    await within(section).findByText(/A token is set/)
    expect(db.speakersToken).toBe(true)
    expect(input).toHaveValue('')
    expect(document.body.innerHTML).not.toContain(TOKEN)
    await waitFor(() => expect(cachedMutations(client)).not.toContain(TOKEN))
    await user.click(within(section).getByRole('button', { name: 'Remove token' }))
    await within(section).findByText(/No token set/)
    expect(db.speakersToken).toBe(false)
  })

  it('shows why a token was refused', async () => {
    const { user, db, client } = renderApp('default', '#/settings/speakers')
    db.settings.speaker_backend = 'pyannote'
    const section = await screen.findByRole('region', { name: 'Speaker labels' })
    await user.type(await within(section).findByLabelText('Hugging Face token'), 'hf_bad-token')
    await user.click(within(section).getByRole('button', { name: 'Save token' }))
    expect(await within(section).findByRole('alert')).toBeInTheDocument()
    expect(db.speakersToken).toBe(false)
    await waitFor(() => expect(cachedMutations(client)).not.toContain('hf_bad-token'))
    expect(within(section).getByRole('alert')).toBeInTheDocument()
  })

  it('saves the default for new meetings', async () => {
    const { user, db } = renderApp('default', '#/settings/speakers')
    const section = await screen.findByRole('region', { name: 'Speaker labels' })
    await user.click(within(section).getByRole('checkbox', { name: 'Label speakers in new meetings' }))
    await within(section).findByText('Saved')
    expect(db.settings.label_speakers_default).toBe(true)
  })
})
