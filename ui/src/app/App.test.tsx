import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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
  return { db, user: userEvent.setup() }
}

const WAIT = { timeout: 4000 }

describe('the app against the mock service', () => {
  it('lists meetings by day with their status', async () => {
    renderApp()
    const list = await screen.findByRole('region', { name: 'All meetings' })
    await within(list).findByText('Weekly sync: release planning')
    expect(within(list).getByRole('heading', { name: /Today/ })).toBeInTheDocument()
    expect(within(list).getByRole('heading', { name: /Yesterday/ })).toBeInTheDocument()
    expect(within(list).getByText('Failed at writing summary')).toBeInTheDocument()
    expect(within(list).getByText('Queued for processing')).toBeInTheDocument()
    expect(screen.getByText('Not recording')).toBeInTheDocument()
  })

  it('opens a meeting with its summary and says what the cloud engine is sent', async () => {
    const { user } = renderApp()
    await user.click(await screen.findByRole('button', { name: /Weekly sync: release planning/ }))
    expect(await screen.findByRole('heading', { name: 'Decisions' })).toBeInTheDocument()
    expect(screen.getAllByText(/transcript and your notes are sent to Claude/).length).toBeGreaterThan(0)
    expect(window.location.hash).toBe('#/meetings/1')
  })

  it('shows a failed meeting with its error and retries it', async () => {
    const { user, db } = renderApp('default', '#/meetings/3')
    expect(await screen.findByText('Ollama is not running at http://127.0.0.1:11434.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(db.jobs.filter((j) => j.meeting_id === 3).at(-1)?.state).toBe('running'))
  })

  it('filters by space', async () => {
    const { user } = renderApp()
    await screen.findByText('Weekly sync: release planning')
    await user.click(screen.getByRole('button', { name: 'Personal' }))
    const list = await screen.findByRole('region', { name: 'Personal' })
    await waitFor(() => expect(within(list).queryByText('Weekly sync: release planning')).not.toBeInTheDocument())
    expect(within(list).getByText('Kaffeprat om flytting')).toBeInTheDocument()
  })

  it('shows the empty state on a new install', async () => {
    renderApp('empty')
    expect(await screen.findByText('No meetings yet')).toBeInTheDocument()
    expect(screen.getByText('Your meetings will show up here')).toBeInTheDocument()
  })

  it('makes a running recording unmistakable and pauses it', async () => {
    const { user, db } = renderApp('recording')
    const bar = await screen.findByRole('banner')
    await within(bar).findByText('Recording')
    expect(within(bar).getByText('Microphone')).toBeInTheDocument()
    expect(within(bar).getByText('Computer audio')).toBeInTheDocument()
    expect(document.title).toContain('Recording')
    await user.click(within(bar).getByRole('button', { name: 'Pause' }))
    await within(bar).findByText('Paused', undefined, WAIT)
    expect(db.recording?.state).toBe('paused')
  })

  it('starts a recording with a title, space and engine', async () => {
    const { user, db } = renderApp('empty')
    await user.click(await screen.findByRole('button', { name: 'New recording' }))
    const dialog = screen.getByRole('dialog', { name: 'New recording' })
    await user.type(within(dialog).getByLabelText('Title'), 'Planning poker')
    await user.click(within(dialog).getByLabelText('Personal'))
    await user.selectOptions(within(dialog).getByLabelText('Summary engine'), 'ollama')
    expect(within(dialog).getByText(/Nothing is sent anywhere/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Start recording' }))
    await waitFor(() => expect(db.recording).not.toBeNull())
    expect(db.meetings.at(-1)).toMatchObject({ title: 'Planning poker', space: 'personal', engine: 'ollama' })
  })

  it('saves notes automatically and shows when they are saved', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    await user.click(await screen.findByRole('tab', { name: 'My notes' }))
    const editor = screen.getByRole('textbox', { name: 'My notes' })
    await user.type(editor, 'Check the dry run')
    expect(screen.getByText('Not saved yet')).toBeInTheDocument()
    await screen.findByText('Saved', undefined, WAIT)
    expect(db.meetings.find((m) => m.id === 1)?.note).toContain('Check the dry run')
  })

  it('creates a tag with a color and assigns it', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    await user.click(await screen.findByRole('button', { name: 'Tag' }))
    await user.type(screen.getByLabelText('Find or create a tag'), 'Retro')
    await user.click(screen.getByLabelText('Green'))
    await user.click(screen.getByRole('button', { name: 'Create “Retro”' }))
    await waitFor(() => {
      const tag = db.tags.find((t) => t.name === 'Retro')
      expect(tag?.color).toBe('#2e7d4f')
      expect(db.meetings.find((m) => m.id === 1)?.tagIds).toContain(tag?.id)
    })
  })

  it('deletes a meeting only after confirmation', async () => {
    const { user, db } = renderApp('default', '#/meetings/5')
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete this meeting?' })
    expect(db.meetings.some((m) => m.id === 5)).toBe(true)
    await user.click(within(dialog).getByRole('button', { name: 'Delete meeting' }))
    await waitFor(() => expect(db.meetings.some((m) => m.id === 5)).toBe(false))
    await waitFor(() => expect(window.location.hash).toBe('#/'))
  })

  it('renames a speaker in the transcript', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    await user.click(await screen.findByRole('tab', { name: 'Transcript' }))
    await user.click(await screen.findByRole('button', { name: 'Rename Speaker 1' }))
    const input = screen.getByLabelText('New name for Speaker 1')
    await user.clear(input)
    await user.type(input, 'Product owner{Enter}')
    await waitFor(() =>
      expect(db.meetings.find((m) => m.id === 1)?.speakers.find((s) => s.label === 'Speaker 1')?.display_name).toBe(
        'Product owner',
      ),
    )
    expect((await screen.findAllByText('Product owner')).length).toBeGreaterThan(1)
  })

  it('changes a setting and shows it saved', async () => {
    const { user, db } = renderApp('default', '#/settings')
    const input = await screen.findByLabelText('Ollama model')
    await user.type(input, 'qwen3:14b')
    const section = screen.getByRole('region', { name: 'Summary engines' })
    await user.click(within(section).getByRole('button', { name: 'Save' }))
    await within(section).findByText('Saved')
    expect(db.settings.ollama_model).toBe('qwen3:14b')
  })
})
