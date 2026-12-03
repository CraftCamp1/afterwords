import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetClient } from '../api/client'
import { COMPARE_CLOUD_KEY } from '../features/meeting/CompareControls'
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
  vi.restoreAllMocks()
})

function renderApp(hash: string) {
  const { server, db } = createMockServer('default')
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
  return { db, view, user: userEvent.setup() }
}

const WAIT = { timeout: 4000 }

const page = () => screen.getByRole('main')

const others = () => screen.getByRole('region', { name: 'Notes from others' })

describe('a meeting without a recording', () => {
  it('is made from the sidebar and shows only what such a meeting has', async () => {
    const { user, db } = renderApp('#/meetings/1')
    await user.click(await screen.findByRole('button', { name: 'New meeting without a recording' }))
    const dialog = screen.getByRole('dialog', { name: 'New meeting without a recording' })
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))
    expect(within(dialog).getByText('Give the meeting a title.')).toBeInTheDocument()

    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Notes from the site visit{Enter}')
    expect(await screen.findByRole('heading', { name: 'Notes from the site visit', level: 1 })).toBeInTheDocument()
    const created = db.meetings.find((m) => m.title === 'Notes from the site visit')
    expect(created?.recorded).toBe(false)
    expect(window.location.hash).toBe(`#/meetings/${String(created?.id)}`)

    expect(within(page()).getByText('No recording')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Transcript' })).not.toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Transcript' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    const menu = screen.getByRole('menu', { name: 'More actions' })
    expect(within(menu).queryByRole('menuitem', { name: /Copy summary/ })).not.toBeInTheDocument()
    expect(within(menu).queryByRole('menuitem', { name: /Retry/ })).not.toBeInTheDocument()
  })
})

describe('notes from others', () => {
  it('adds pasted notes, refuses the owner names, edits and deletes', async () => {
    const { user, db } = renderApp('#/meetings/12')
    await user.click(await screen.findByRole('button', { name: 'Add notes' }))
    const form = screen.getByRole('form', { name: 'Add notes' })
    await user.type(within(form).getByRole('textbox', { name: 'Whose notes' }), 'me')
    await user.type(within(form).getByRole('textbox', { name: 'Notes' }), '- Delivery in March')
    await user.click(within(form).getByRole('button', { name: 'Add notes' }))
    expect(within(form).getByText("Use the other person's name, not Me or You.")).toBeInTheDocument()
    expect(within(form).getByRole('textbox', { name: 'Whose notes' })).toHaveAttribute('aria-invalid', 'true')

    await user.clear(within(form).getByRole('textbox', { name: 'Whose notes' }))
    await user.type(within(form).getByRole('textbox', { name: 'Whose notes' }), 'Colleague A')
    await user.click(within(form).getByRole('button', { name: 'Add notes' }))
    const note = await within(others()).findByRole('article', { name: 'Notes from Colleague A' })
    expect(within(note).getByText('- Delivery in March')).toBeInTheDocument()
    expect(db.meetings.find((m) => m.id === 12)?.otherNotes).toHaveLength(1)
    expect(within(others()).getByRole('button', { name: 'Add notes' })).toHaveFocus()

    await user.click(within(note).getByRole('button', { name: 'Edit the notes from Colleague A' }))
    const edit = screen.getByRole('form', { name: 'Edit the notes from Colleague A' })
    await user.type(within(edit).getByRole('textbox', { name: 'Notes' }), '\n- Price list next week')
    await user.click(within(edit).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(db.meetings.find((m) => m.id === 12)?.otherNotes[0]?.body_markdown).toContain('Price list'))

    await user.click(await within(others()).findByRole('button', { name: 'Delete the notes from Colleague A' }))
    const confirm = screen.getByRole('dialog', { name: 'Delete these notes?' })
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(db.meetings.find((m) => m.id === 12)?.otherNotes).toHaveLength(0))
    await waitFor(() => expect(within(others()).getByRole('heading', { name: 'Notes from others' })).toHaveFocus())
    expect(within(others()).queryByRole('article')).not.toBeInTheDocument()
  })

  it('reads a .md file into the form and turns other files away', async () => {
    const { user, view } = renderApp('#/meetings/12')
    await user.click(await screen.findByRole('button', { name: 'Add notes' }))
    const form = screen.getByRole('form', { name: 'Add notes' })
    const input = view.container.querySelector<HTMLInputElement>('input[type="file"]')
    if (!input) throw new Error('no file input')

    fireEvent.change(input, { target: { files: [new File(['%PDF'], 'notes.pdf', { type: 'application/pdf' })] } })
    expect(await within(form).findByText('Only .md and .txt files can be added.')).toBeInTheDocument()

    fireEvent.change(input, { target: { files: [new File(['- From the file'], 'notes.md', { type: 'text/markdown' })] } })
    await waitFor(() => expect(within(form).getByRole('textbox', { name: 'Notes' })).toHaveValue('- From the file'))
    expect(within(form).queryByText('Only .md and .txt files can be added.')).not.toBeInTheDocument()
  })

  it('asks before throwing away typed notes, once', async () => {
    const { user } = renderApp('#/meetings/12')
    await user.click(await screen.findByRole('button', { name: 'Add notes' }))
    let form = screen.getByRole('form', { name: 'Add notes' })
    await user.click(within(form).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Add notes' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add notes' }))
    form = screen.getByRole('form', { name: 'Add notes' })
    await user.type(within(form).getByRole('textbox', { name: 'Notes' }), '- A point')
    await user.keyboard('{Escape}')
    const confirm = screen.getByRole('dialog', { name: 'Discard these notes?' })
    await user.click(within(confirm).getByRole('button', { name: 'Keep editing' }))
    expect(within(form).getByRole('textbox', { name: 'Notes' })).toHaveValue('- A point')

    await user.click(within(form).getByRole('button', { name: 'Cancel' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Discard these notes?' })).getByRole('button', { name: 'Discard' }))
    expect(screen.queryByRole('form', { name: 'Add notes' })).not.toBeInTheDocument()
  })

  it('checks the limits before sending', async () => {
    const { user, db } = renderApp('#/meetings/12')
    await user.click(await screen.findByRole('button', { name: 'Add notes' }))
    const form = screen.getByRole('form', { name: 'Add notes' })
    fireEvent.change(within(form).getByRole('textbox', { name: 'Whose notes' }), { target: { value: 'A'.repeat(101) } })
    fireEvent.change(within(form).getByRole('textbox', { name: 'Notes' }), { target: { value: 'x'.repeat(100_001) } })
    await user.click(within(form).getByRole('button', { name: 'Add notes' }))
    expect(within(form).getByText('The name can be at most 100 characters.')).toBeInTheDocument()
    expect(within(form).getByText(/^The notes can be at most 100,000 characters/)).toBeInTheDocument()
    expect(db.meetings.find((m) => m.id === 12)?.otherNotes).toHaveLength(0)
  })

  it('stops at 20 notes', async () => {
    const { db } = renderApp('#/meetings/12')
    const meeting = db.meetings.find((m) => m.id === 12)
    if (!meeting) throw new Error('no meeting')
    meeting.otherNotes = Array.from({ length: 20 }, (_, i) => ({
      id: 100 + i,
      meeting_id: 12,
      author: `Colleague ${String(i + 1)}`,
      body_markdown: '- A point',
      created_at: meeting.started_at,
      updated_at: meeting.started_at,
    }))
    expect(await screen.findByRole('button', { name: 'Add notes' }, WAIT)).toBeDisabled()
    expect(screen.getByText('A meeting holds at most 20 added notes.')).toBeInTheDocument()
  })
})

describe('compare and combine', () => {
  it('asks once before the first cloud run, then shows the run in the page and the list', async () => {
    const { user, db } = renderApp('#/meetings/11')
    const compare = await screen.findByRole('button', { name: 'Compare and combine' }, WAIT)
    await waitFor(() => expect(compare).not.toHaveAttribute('aria-disabled'))
    await user.click(compare)
    const notice = screen.getByRole('dialog', { name: 'Compare with Claude (Claude Code sign-in)?' })
    expect(within(notice).getByText(/are sent to Anthropic \(Claude\) to write the comparison/)).toBeInTheDocument()
    await user.click(within(notice).getByRole('button', { name: 'Cancel' }))
    expect(db.jobs.some((j) => j.meeting_id === 11)).toBe(false)

    await user.click(compare)
    await user.click(
      within(screen.getByRole('dialog', { name: 'Compare with Claude (Claude Code sign-in)?' })).getByRole('button', { name: 'Continue' }),
    )
    expect(localStorage.getItem(COMPARE_CLOUD_KEY)).toBe(JSON.stringify(['claude']))
    const status = await screen.findByText('Comparing the notes…', undefined, WAIT)
    // One engine call has no progress to show: words only, and the bar waits instead of counting.
    const live = status.closest('[aria-live]')
    expect(live).toHaveTextContent(/^Comparing the notes…$/)
    expect(live?.parentElement).not.toHaveTextContent(/%/)
    expect(screen.getByRole('progressbar', { name: 'Comparison progress' })).toHaveAttribute('aria-valuenow', '0')
    // The button that started the run keeps focus, and cannot start another.
    expect(compare).toHaveFocus()
    expect(compare).toHaveAttribute('aria-disabled', 'true')
    await user.click(compare)
    expect(db.jobs.filter((j) => j.meeting_id === 11)).toHaveLength(1)
    const job = db.jobs.find((j) => j.meeting_id === 11)
    expect(job).toMatchObject({ kind: 'compare', engine: 'claude' })

    const row = within(screen.getByRole('region', { name: 'All meetings' })).getByRole('button', { name: /Planning workshop/ })
    expect(within(row).getByText('Comparing notes')).toBeInTheDocument()
    expect(within(row).queryByText(/Processing|failed/i)).not.toBeInTheDocument()
    expect(within(page()).queryByText(/Processing/)).not.toBeInTheDocument()

    // Finish the run at once instead of waiting the mock's six seconds.
    if (job) db.jobStarted.set(job.id, Date.now() - 60_000)
    expect(await screen.findByRole('textbox', { name: 'Combined notes' }, WAIT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compare again' })).toBeInTheDocument()
  })

  it('names the general engine and its host before a hosted run', async () => {
    const { user, db } = renderApp('#/meetings/11')
    const meeting = db.meetings.find((m) => m.id === 11)
    if (meeting) meeting.engine = 'openai'
    const compare = await screen.findByRole('button', { name: 'Compare and combine' }, WAIT)
    await waitFor(() => expect(compare).not.toHaveAttribute('aria-disabled'))
    await user.click(compare)
    const notice = screen.getByRole('dialog', { name: 'Compare with llm.example.test?' })
    expect(within(notice).getByText(/are sent to llm\.example\.test to write the comparison/)).toBeInTheDocument()
  })

  it('asks again for a host it was not asked about, and keeps only host names', async () => {
    localStorage.setItem('meetingnotes.compareCloudAcknowledged', 'true')
    localStorage.setItem(COMPARE_CLOUD_KEY, JSON.stringify(['llm.example.test']))
    const { user, db } = renderApp('#/meetings/11')
    db.engines.openai = { ...db.engines.openai, baseUrl: 'https://llm2.example.test/v1' }
    const meeting = db.meetings.find((m) => m.id === 11)
    if (meeting) meeting.engine = 'openai'
    const compare = await screen.findByRole('button', { name: 'Compare and combine' }, WAIT)
    await waitFor(() => expect(compare).not.toHaveAttribute('aria-disabled'))
    await user.click(compare)
    const notice = screen.getByRole('dialog', { name: 'Compare with llm2.example.test?' })
    await user.click(within(notice).getByRole('button', { name: 'Continue' }))
    expect(localStorage.getItem(COMPARE_CLOUD_KEY)).toBe(JSON.stringify(['llm.example.test', 'llm2.example.test']))
    expect(localStorage.getItem('meetingnotes.compareCloudAcknowledged')).toBeNull()
  })

  it('does not ask again for a host already agreed to', async () => {
    localStorage.setItem(COMPARE_CLOUD_KEY, JSON.stringify(['llm.example.test']))
    const { user, db } = renderApp('#/meetings/11')
    const meeting = db.meetings.find((m) => m.id === 11)
    if (meeting) meeting.engine = 'openai'
    const compare = await screen.findByRole('button', { name: 'Compare and combine' }, WAIT)
    await waitFor(() => expect(compare).not.toHaveAttribute('aria-disabled'))
    await user.click(compare)
    expect(screen.queryByRole('dialog', { name: /^Compare with/ })).not.toBeInTheDocument()
    expect(await screen.findByText(/^Comparing the notes/, undefined, WAIT)).toBeInTheDocument()
  })

  it('does not ask with the general engine pointed at this PC', async () => {
    const { user, db } = renderApp('#/meetings/11')
    db.engines.openai = { ...db.engines.openai, baseUrl: 'http://127.0.0.1:1234/v1', keySet: false }
    const meeting = db.meetings.find((m) => m.id === 11)
    if (meeting) meeting.engine = 'openai'
    const compare = await screen.findByRole('button', { name: 'Compare and combine' }, WAIT)
    await waitFor(() => expect(compare).not.toHaveAttribute('aria-disabled'))
    await user.click(compare)
    expect(screen.queryByRole('dialog', { name: /^Compare with/ })).not.toBeInTheDocument()
    expect(await screen.findByText(/^Comparing the notes/, undefined, WAIT)).toBeInTheDocument()
  })

  it('does not ask with a local engine', async () => {
    const { user, db } = renderApp('#/meetings/11')
    const meeting = db.meetings.find((m) => m.id === 11)
    if (meeting) meeting.engine = 'ollama'
    const compare = await screen.findByRole('button', { name: 'Compare and combine' }, WAIT)
    await waitFor(() => expect(compare).not.toHaveAttribute('aria-disabled'))
    await user.click(compare)
    expect(screen.queryByRole('dialog', { name: /^Compare with/ })).not.toBeInTheDocument()
    expect(await screen.findByText(/^Comparing the notes/, undefined, WAIT)).toBeInTheDocument()
  })

  it('says why a run failed and retries it', async () => {
    const { user, db } = renderApp('#/meetings/13')
    expect(
      await screen.findByText('The comparison could not be written: Ollama is not running at http://127.0.0.1:11434.', undefined, WAIT),
    ).toBeInTheDocument()
    const row = within(screen.getByRole('region', { name: 'All meetings' })).getByRole('button', { name: /Team retro/ })
    expect(within(row).queryByText(/failed/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText(/^Comparing the notes/, undefined, WAIT)).toBeInTheDocument()
    expect(db.jobs.filter((j) => j.meeting_id === 13 && j.kind === 'compare')).toHaveLength(2)
  })

  it('explains why it cannot compare yet', async () => {
    const { db } = renderApp('#/meetings/12')
    const meeting = db.meetings.find((m) => m.id === 12)
    meeting?.otherNotes.push({
      id: 99,
      meeting_id: 12,
      author: 'Colleague A',
      body_markdown: '- A point',
      created_at: meeting.started_at,
      updated_at: meeting.started_at,
    })
    const compare = await screen.findByRole('button', { name: 'Compare and combine' }, WAIT)
    await waitFor(() => expect(compare).toHaveAttribute('aria-disabled', 'true'))
    await waitFor(() => expect(compare).toHaveAccessibleDescription('The meeting needs at least two notes with text to compare.'))
  })
})

describe('the result', () => {
  it('says in one line what the comparison found and opens its view', async () => {
    const { user } = renderApp('#/meetings/10')
    const result = await screen.findByRole('region', { name: 'Combined notes' }, WAIT)
    expect(within(result).getByText('3 disagreements, 2 points only in one.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Disagreements/ })).not.toBeInTheDocument()

    await user.click(within(result).getByRole('button', { name: 'Open comparison' }))
    await waitFor(() => expect(window.location.hash).toBe('#/meetings/10?tab=comparison'))
    expect(screen.getByRole('heading', { name: 'Comparison', level: 2 })).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'Steering group: rollout plan', level: 1 })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Your notes' })).not.toBeInTheDocument()
  })

  it('says when the notes agree', async () => {
    const { db } = renderApp('#/meetings/13')
    const comparison = db.comparisons.find((c) => c.meeting_id === 13)
    if (comparison) comparison.only_in_one = []
    const result = await screen.findByRole('region', { name: 'Combined notes' }, WAIT)
    expect(within(result).getByText('The notes agree.')).toBeInTheDocument()
  })

  it('saves edits to the combined notes and asks before comparing again', async () => {
    localStorage.setItem(COMPARE_CLOUD_KEY, JSON.stringify(['claude']))
    const { user, db } = renderApp('#/meetings/10')
    const editor = await screen.findByRole('textbox', { name: 'Combined notes' }, WAIT)
    await user.type(editor, 'Checked with the board.')
    expect(await window.meetingNotes?.flushNotes()).toBe(true)
    const latest = db.comparisons.find((c) => c.id === 2)
    expect(latest?.body_markdown).toContain('Checked with the board.')
    expect(latest?.edited).toBe(true)
    expect(await screen.findByText('Edited')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Compare again' }))
    const confirm = screen.getByRole('dialog', { name: 'Compare again?' })
    expect(within(confirm).getByText('Your edited combined notes are kept as an earlier version.')).toBeInTheDocument()
    await user.click(within(confirm).getByRole('button', { name: 'Compare again' }))
    expect(await screen.findByText(/^Comparing the notes/, undefined, WAIT)).toBeInTheDocument()
    // An edit typed during the run could land after its last check, so editing waits.
    const paused = screen.getByRole('textbox', { name: 'Combined notes' })
    expect(paused).toHaveAttribute('readonly')
    expect(paused).toHaveValue(latest?.body_markdown)
    expect(paused).toHaveAccessibleDescription('Editing is paused while the notes are compared.')
  })

  it('fails a run when the combined notes were edited meanwhile', async () => {
    localStorage.setItem(COMPARE_CLOUD_KEY, JSON.stringify(['claude']))
    const { user, db } = renderApp('#/meetings/10')
    const compare = await screen.findByRole('button', { name: 'Compare again' }, WAIT)
    await waitFor(() => expect(compare).not.toHaveAttribute('aria-disabled'))
    await user.click(compare)
    await screen.findByText(/^Comparing the notes/, undefined, WAIT)

    // As if a queued run's draft was edited just before the run started.
    const latest = db.comparisons.find((c) => c.id === 2)
    if (latest) latest.edited_at = new Date().toISOString()
    const job = db.jobs.find((j) => j.meeting_id === 10 && j.state === 'running' && j.kind === 'compare')
    if (job) db.jobStarted.set(job.id, Date.now() - 60_000)
    expect(
      await screen.findByText(
        'The comparison could not be written: The combined notes were edited after this run was started. Start a new comparison.',
        undefined,
        WAIT,
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Compare again' })).not.toHaveAttribute('aria-disabled')
  })

  it('does not wait for a transcript while comparing', async () => {
    localStorage.setItem(COMPARE_CLOUD_KEY, JSON.stringify(['claude']))
    const { user, db } = renderApp('#/meetings/10')
    const meeting = db.meetings.find((m) => m.id === 10)
    if (meeting) meeting.segments = []
    const compare = await screen.findByRole('button', { name: 'Compare again' }, WAIT)
    await waitFor(() => expect(compare).not.toHaveAttribute('aria-disabled'))
    await user.click(compare)
    await screen.findByText('Comparing the notes…', undefined, WAIT)
    const drawer = screen.getByRole('complementary', { name: 'Transcript' })
    expect(await within(drawer).findByText('No speech was found in this recording.', undefined, WAIT)).toBeInTheDocument()
    expect(within(drawer).queryByText(/appears here when transcription is done/)).not.toBeInTheDocument()
  })

  it('says when the notes changed after the comparison', async () => {
    const { user } = renderApp('#/meetings/10')
    await screen.findByRole('region', { name: 'Combined notes' }, WAIT)
    expect(screen.queryByText('The notes have changed since this comparison was made.')).not.toBeInTheDocument()

    await user.click(within(others()).getByRole('button', { name: 'Delete the notes from Colleague A' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete these notes?' })).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('The notes have changed since this comparison was made.', undefined, WAIT)).toBeInTheDocument()
  })

  it('says so when your own notes change too', async () => {
    const { user } = renderApp('#/meetings/10')
    await user.type(await screen.findByRole('textbox', { name: 'Your notes' }, WAIT), '- One more point')
    await window.meetingNotes?.flushNotes()
    expect(await screen.findByText('The notes have changed since this comparison was made.')).toBeInTheDocument()
  })

  it('shows an earlier version read-only', async () => {
    const { user } = renderApp('#/meetings/10')
    await user.click(await screen.findByRole('button', { name: '2 versions of the combined notes' }, WAIT))
    const items = screen.getAllByRole('menuitemradio')
    const older = items.at(-1)
    if (!older) throw new Error('no older version')
    await user.click(older)
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Combined notes' })).toHaveAttribute('readonly'))
    expect(screen.getByText(/^An earlier version/)).toBeInTheDocument()
    expect(screen.getByText('The notes agree.')).toBeInTheDocument()

    // The view shows the same version, and says so.
    await user.click(screen.getByRole('button', { name: /^Comparison/ }))
    const view = await screen.findByRole('region', { name: 'Comparison' })
    expect(within(view).getByText('An earlier version, shown as it was saved.')).toBeInTheDocument()
    expect(within(view).getByText('No disagreements found.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Comparison' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('opens search hits in notes from others and the combined notes', async () => {
    const { user } = renderApp('#/meetings/10?q=pilot')
    await user.click(await screen.findByRole('button', { name: /^Colleague A's notes/ }, WAIT))
    await waitFor(() => expect(window.location.hash).toMatch(/tab=others&line=\d+/))
    const combined = screen.getAllByRole('button', { name: /^Combined notes/ }).find((b) => b.hasAttribute('data-search-result'))
    if (!combined) throw new Error('no combined hit')
    await user.click(combined)
    await waitFor(() => expect(window.location.hash).toMatch(/tab=combined$/))
  })

  it('offers the combined notes and the notes from others to copy', async () => {
    const { user } = renderApp('#/meetings/10')
    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Copy…' }))
    const dialog = screen.getByRole('dialog', { name: 'Copy' })
    expect(within(dialog).getByRole('checkbox', { name: 'Combined notes' })).toBeChecked()
    expect(within(dialog).getByRole('checkbox', { name: 'Notes from others' })).not.toBeChecked()
  })
})

describe('the comparison view', () => {
  const toggle = () => screen.getByRole('button', { name: /^Comparison/ })
  const view = () => screen.getByRole('region', { name: 'Comparison' })
  const block = (topic: string) => {
    const item = screen.getByRole('heading', { name: topic, level: 4 }).closest('li')
    if (!item) throw new Error(`no block for ${topic}`)
    return item
  }

  it('is a toggle in the top bar, with the number of disagreements', async () => {
    const { user } = renderApp('#/meetings/10')
    const button = await screen.findByRole('button', { name: 'Comparison, 3 disagreements' }, WAIT)
    expect(button).toHaveAttribute('aria-pressed', 'false')

    await user.click(button)
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(window.location.hash).toBe('#/meetings/10?tab=comparison')
    await waitFor(() => expect(within(view()).getByRole('heading', { name: 'Comparison', level: 2 })).toHaveFocus())

    await user.click(button)
    expect(window.location.hash).toBe('#/meetings/10')
    expect(screen.queryByRole('region', { name: 'Comparison' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Your notes' })).toBeInTheDocument()
    expect(button).toHaveFocus()
  })

  it('goes back to the notes page with Back and gives focus to the toggle', async () => {
    const { user } = renderApp('#/meetings/10')
    await user.click(await screen.findByRole('button', { name: 'Open comparison' }, WAIT))
    await screen.findByRole('region', { name: 'Comparison' })
    window.history.back()
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Comparison' })).not.toBeInTheDocument())
    expect(window.location.hash).toBe('#/meetings/10')
    expect(toggle()).toHaveFocus()
  })

  it('is not offered without a comparison, and has no count without disagreements', async () => {
    renderApp('#/meetings/11')
    await screen.findByRole('button', { name: 'Compare and combine' }, WAIT)
    expect(screen.queryByRole('button', { name: /^Comparison/ })).not.toBeInTheDocument()
    stop?.()

    renderApp('#/meetings/13')
    expect(await screen.findByRole('button', { name: 'Comparison' }, WAIT)).toBeInTheDocument()
  })

  it('opens from the address and leaves it when another meeting is opened', async () => {
    const { user } = renderApp('#/meetings/10?tab=comparison')
    await screen.findByRole('region', { name: 'Comparison' }, WAIT)
    await user.click(within(screen.getByRole('region', { name: 'All meetings' })).getByRole('button', { name: /Team retro/ }))
    await waitFor(() => expect(window.location.hash).toBe('#/meetings/13'))
    expect(await screen.findByRole('region', { name: 'Combined notes' }, WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Comparison' })).not.toBeInTheDocument()
  })

  it('puts the disagreements first, side by side with yours first, then the rest', async () => {
    renderApp('#/meetings/14?tab=comparison')
    await screen.findByRole('region', { name: 'Comparison' }, WAIT)
    const titles = within(view())
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent)
    expect(titles).toEqual(['Disagreements 3', 'Only in one 4', 'In both (2)'])

    const claims = within(block('When the sprint starts')).getAllByRole('listitem')
    expect(claims.map((c) => c.textContent)).toEqual([
      'YouMonday the 12th.',
      'Colleague AWednesday the 14th.',
      'Colleague BMonday the 12th, with the kickoff in the afternoon.',
    ])
    expect(claims[0]?.parentElement).toHaveClass('three')
    // A person keeps their column when one of the notes says nothing on a topic.
    const two = within(block('Who runs the interviews')).getAllByRole('listitem')
    expect(two.map((c) => c.textContent)).toEqual(['YouColleague B, and I take notes.', 'Colleague BColleague A.'])
    expect(two[1]).toHaveClass('col3')
    // No transcript, so no verdict.
    expect(within(view()).queryByText(/^The transcript/)).not.toBeInTheDocument()

    const only = screen.getByRole('region', { name: 'Only in one 4' })
    expect(within(only).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['You', 'Colleague A', 'Colleague B'])
  })

  it('says what the transcript supports and opens the drawer at its line', async () => {
    const { user } = renderApp('#/meetings/10?tab=comparison')
    await screen.findByRole('region', { name: 'Comparison' }, WAIT)
    expect(within(view()).getAllByText('The transcript is evidence, not the truth. Check before you send.')).toHaveLength(1)

    const pilot = block('Where the pilot starts')
    expect(within(pilot).getByText('The transcript supports you')).toBeInTheDocument()
    const [mine, theirs] = within(pilot).getAllByRole('listitem')
    expect(mine).toHaveTextContent(/^You\s*Supported by the transcript/)
    expect(theirs).not.toHaveTextContent('Supported')
    expect(within(block('When the board gets the plan')).getByText('The transcript does not settle this.')).toBeInTheDocument()

    await user.click(within(pilot).getByRole('button', { name: 'Open the transcript at 0:14' }))
    await waitFor(() => expect(window.location.hash).toMatch(/^#\/meetings\/10\?tab=comparison&line=\d+$/))
    const drawer = screen.getByRole('complementary', { name: 'Transcript' })
    expect(within(drawer).getByText(/The east goes first/).closest('li')).toHaveAttribute('aria-current', 'true')
    expect(view()).toBeInTheDocument()
  })

  it('filters on one group, keeps in both folded until asked, and disables empty groups', async () => {
    const { user } = renderApp('#/meetings/10?tab=comparison')
    await screen.findByRole('region', { name: 'Comparison' }, WAIT)
    const filters = screen.getByRole('group', { name: 'Show' })
    expect(within(filters).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')

    const inBoth = screen.getByRole('button', { name: 'In both (2)', expanded: false })
    expect(screen.getByText('There is a pilot before the rest of the regions.')).not.toBeVisible()
    await user.click(inBoth)
    expect(inBoth).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('There is a pilot before the rest of the regions.')).toBeVisible()
    await user.click(inBoth)

    await user.click(within(filters).getByRole('button', { name: 'Only in one (2)' }))
    expect(within(filters).getByRole('button', { name: 'Only in one (2)' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(filters).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(view()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Only in one 2'])

    await user.click(within(filters).getByRole('button', { name: 'In both (2)' }))
    expect(screen.getByRole('button', { name: 'In both (2)', expanded: true })).toBeInTheDocument()
    expect(screen.getByText('There is a pilot before the rest of the regions.')).toBeVisible()
    expect(screen.queryByRole('heading', { name: /^Disagreements/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Whose notes' })).not.toBeInTheDocument()
  })

  it('says when there are no disagreements, and shows a failed run', async () => {
    renderApp('#/meetings/13?tab=comparison')
    await screen.findByRole('region', { name: 'Comparison' }, WAIT)
    expect(within(view()).getByRole('heading', { name: 'Disagreements 0' })).toBeInTheDocument()
    expect(within(view()).getByText('No disagreements found.')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name: 'Disagreements (0)' })).toBeDisabled()
    expect(
      await within(view()).findByText('The comparison could not be written: Ollama is not running at http://127.0.0.1:11434.', undefined, WAIT),
    ).toBeInTheDocument()
    expect(within(view()).getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('filters by person when there are more than two notes', async () => {
    const { user } = renderApp('#/meetings/14?tab=comparison')
    await screen.findByRole('region', { name: 'Comparison' }, WAIT)
    const people = screen.getByRole('group', { name: 'Whose notes' })
    expect(within(people).getAllByRole('button').map((b) => b.textContent)).toEqual(['Everyone', 'You', 'Colleague A', 'Colleague B'])

    await user.click(within(people).getByRole('button', { name: 'Colleague A' }))
    expect(within(view()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Disagreements 2',
      'Only in one 2',
      'In both (1)',
    ])
    expect(screen.queryByRole('heading', { name: 'Who runs the interviews' })).not.toBeInTheDocument()
  })
})

describe('templates', () => {
  it('lists the compare template', async () => {
    renderApp('#/settings')
    expect(await screen.findByText('Compare and combine notes', undefined, WAIT)).toBeInTheDocument()
  })
})
