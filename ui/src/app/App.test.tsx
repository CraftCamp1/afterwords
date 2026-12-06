import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetClient } from '../api/client'
import type { Scenario } from '../mocks/data'
import { createMockServer } from '../mocks/node'
import { App } from './App'
import { Providers } from './Providers'
import { createQueryClient } from './queryClient'
import { openTab, pickSpace } from './openTab'

let stop: (() => void) | null = null

afterEach(() => {
  stop?.()
  stop = null
  window.location.hash = ''
  localStorage.clear()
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

/** Media queries as a window of this width would answer them; jsdom answers none. */
function mockWidth(width: number) {
  return vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
    const max = /max-width: (\d+)px/.exec(query)
    return {
      matches: max ? width <= Number(max[1]) : false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    } as unknown as MediaQueryList
  })
}

describe('the app against the mock service', () => {
  it('lists meetings by day with their status', async () => {
    renderApp()
    const list = await screen.findByRole('region', { name: 'All meetings' })
    await within(list).findByText('Weekly sync: release planning')
    expect(within(list).getByRole('heading', { name: 'Today' })).toBeInTheDocument()
    expect(within(list).getByRole('heading', { name: 'Yesterday' })).toBeInTheDocument()
    expect(within(list).getAllByText('Summary failed, retry').length).toBeGreaterThan(0)
    expect(within(list).getByText('Queued')).toBeInTheDocument()
    const recorder = screen.getByRole('region', { name: /^Recorder/ })
    expect(await within(recorder).findByRole('button', { name: 'New recording' })).toBeInTheDocument()
  })

  it('opens a meeting with its summary and says what the cloud engine is sent', async () => {
    const { user } = renderApp()
    const list = await screen.findByRole('region', { name: 'All meetings' })
    const row = await within(list).findByRole('button', { name: /Weekly sync: release planning/ })
    await user.click(row)
    expect(await screen.findByRole('heading', { name: 'Decisions' })).toBeInTheDocument()
    expect(await screen.findByText('Sent to api.anthropic.com')).toBeInTheDocument()
    expect(row).toHaveAttribute('aria-current', 'true')
    expect(window.location.hash).toBe('#/meetings/1')
  })

  it('opens on the summary and shows one part at a time, switched with the tabs or the arrow keys', async () => {
    const { user } = renderApp('default', '#/meetings/1')
    const summary = await screen.findByRole('tab', { name: 'Summary' }, WAIT)
    expect(summary).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Summary' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Summary' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Your notes' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Your notes' }))
    expect(screen.getByRole('textbox', { name: 'Your notes' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Summary' })).not.toBeInTheDocument()

    await user.keyboard('{ArrowLeft}')
    const items = screen.getByRole('tab', { name: /^Action items/ })
    expect(items).toHaveAttribute('aria-selected', 'true')
    expect(items).toHaveFocus()
    expect(screen.getByRole('region', { name: 'Action items' })).toBeInTheDocument()
  })

  it('opens a meeting without a summary on your notes', async () => {
    renderApp('default', '#/meetings/12')
    expect(await screen.findByRole('tab', { name: 'Your notes' }, WAIT)).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('tab', { name: 'Summary' })).not.toBeInTheDocument()
  })

  it('shows a failed meeting with its error and retries it', async () => {
    const { user, db } = renderApp('default', '#/meetings/3')
    const status = await screen.findByRole('region', { name: 'Status' })
    expect(
      within(status).getByText('The summary could not be written: Ollama is not running at http://127.0.0.1:11434.'),
    ).toBeInTheDocument()
    await user.click(within(status).getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(db.jobs.filter((j) => j.meeting_id === 3).at(-1)?.state).toBe('running'))
  })

  it('folds the side menu away and brings it back, and remembers the choice', async () => {
    const { user } = renderApp('default', '#/meetings/1')
    await screen.findByRole('heading', { name: 'Weekly sync: release planning', level: 1 })
    expect(screen.queryByRole('button', { name: 'Show meetings' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Hide the side menu' }))
    // It slides out first.
    await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Meetings and settings' })).not.toBeInTheDocument())
    expect(localStorage.getItem('meetingnotes.sidebarFolded')).toBe('true')
    const show = screen.getByRole('button', { name: 'Show meetings' })
    expect(show).toHaveFocus()

    await user.click(show)
    expect(screen.getByRole('navigation', { name: 'Meetings and settings' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide the side menu' })).toHaveFocus()
  })

  it('brings the folded side menu back for search results', async () => {
    localStorage.setItem('meetingnotes.sidebarFolded', 'true')
    const { user } = renderApp('default', '#/meetings/1')
    await screen.findByRole('heading', { name: 'Weekly sync: release planning', level: 1 })
    const field = screen.getByRole('searchbox', { name: 'Search meetings' })
    await user.type(field, 'plan{Enter}')
    expect(await screen.findByRole('navigation', { name: 'Meetings and settings' })).toBeInTheDocument()
    expect(field).toHaveFocus()
  })

  it('starts a recording from the side menu', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    await screen.findByRole('heading', { name: 'Weekly sync: release planning', level: 1 })
    // Offered once the recorder's own button is.
    await screen.findByRole('button', { name: 'New recording' })
    await user.click(screen.getByRole('button', { name: 'New meeting' }))
    await user.click(screen.getByRole('menuitem', { name: /^Record now/ }))
    await waitFor(() => expect(db.recording).not.toBeNull())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows one settings section at a time, picked in the settings menu', async () => {
    const { user } = renderApp('default', '#/settings')
    const menu = await screen.findByRole('navigation', { name: 'Settings sections' })
    expect(within(menu).getByRole('button', { name: 'Engines' })).toHaveAttribute('aria-current', 'page')
    await screen.findByRole('heading', { name: 'Engines', level: 2 })
    const backup = within(menu).getByRole('button', { name: 'Backup' })
    await user.click(backup)
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Backup', level: 2 })).toHaveFocus())
    expect(backup).toHaveAttribute('aria-current', 'page')
    expect(window.location.hash).toBe('#/settings/backup')
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1)
    // Every entry leads to a section.
    for (const entry of within(menu).getAllByRole('button')) {
      await user.click(entry)
      expect(await screen.findByRole('heading', { level: 2 })).toHaveFocus()
    }
  })

  it('gives Settings the whole side menu, with a way back to the meeting that was open', async () => {
    const { user } = renderApp('default', '#/meetings/1')
    const side = await screen.findByRole('navigation', { name: 'Meetings and settings' })
    await user.click(within(side).getByRole('button', { name: 'Settings' }))
    await within(side).findByRole('navigation', { name: 'Settings sections' })
    expect(within(side).queryByRole('region', { name: 'All meetings' })).not.toBeInTheDocument()
    expect(within(side).queryByRole('button', { name: 'New meeting' })).not.toBeInTheDocument()
    await user.click(within(side).getByRole('button', { name: 'Tags' }))

    await user.click(within(side).getByRole('button', { name: 'Back to meetings' }))
    expect(await within(side).findByRole('region', { name: 'All meetings' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Settings sections' })).not.toBeInTheDocument()
    expect(window.location.hash).toBe('#/')
  })

  it('shows the side menu in Settings even when it was folded away', async () => {
    localStorage.setItem('meetingnotes.sidebarFolded', 'true')
    renderApp('default', '#/settings')
    const side = await screen.findByRole('navigation', { name: 'Meetings and settings' })
    expect(within(side).getByRole('button', { name: 'Back to meetings' })).toBeInTheDocument()
    expect(within(side).queryByRole('button', { name: 'Hide the side menu' })).not.toBeInTheDocument()
  })

  it('closes the narrow side menu on a settings section and moves focus to it', async () => {
    const media = mockWidth(600)
    try {
      const { user } = renderApp('default', '#/settings')
      await screen.findByRole('heading', { name: 'Engines', level: 2 })
      await user.click(screen.getByRole('button', { name: 'Show meetings' }))
      const menu = screen.getByRole('navigation', { name: 'Settings sections' })
      await user.click(within(menu).getByRole('button', { name: 'Backup' }))
      await waitFor(() => expect(screen.getByRole('heading', { name: 'Backup', level: 2 })).toHaveFocus())
      expect(screen.getByRole('main')).not.toHaveAttribute('inert')
    } finally {
      media.mockRestore()
    }
  })

  it('folds a day in the meeting list away and brings it back', async () => {
    const { user } = renderApp()
    const [title] = await screen.findAllByText('Weekly sync: release planning')
    const day = title?.closest('section')
    if (!day) throw new Error('no day')
    const heading = within(day).getByRole('button', { expanded: true })
    await user.click(heading)
    expect(heading).toHaveAttribute('aria-expanded', 'false')
    expect(title).not.toBeVisible()
    // The arrow keys step over what is folded away.
    await user.keyboard('{ArrowDown}')
    expect(document.activeElement).not.toBe(heading)
    expect(day).not.toContainElement(document.activeElement as HTMLElement)
    await user.click(heading)
    expect(title).toBeVisible()
  })

  it('filters by space', async () => {
    const { user } = renderApp()
    await screen.findAllByText('Weekly sync: release planning')
    await pickSpace(user, 'Personal')
    expect(screen.getByRole('button', { name: 'Meetings shown: Personal' })).toBeInTheDocument()
    const list = await screen.findByRole('region', { name: 'Personal' })
    await waitFor(() => expect(within(list).queryByText('Weekly sync: release planning')).not.toBeInTheDocument())
    expect(within(list).getByText('Kaffeprat om flytting')).toBeInTheDocument()
  })

  it('offers a space that was added, names it on its meetings and forgets it when it is removed', async () => {
    const { user, db } = renderApp()
    db.spaces.push({ key: 'side', name: 'Side project', export_dir: '' })
    const moved = db.meetings.find((m) => m.title === 'Kaffeprat om flytting')
    if (moved) moved.space = 'side'
    expect((await screen.findByText('Kaffeprat om flytting')).closest('button')).toHaveTextContent('Side project')
    await pickSpace(user, 'Side project')
    const list = await screen.findByRole('region', { name: 'Side project' })
    await waitFor(() => expect(within(list).queryByText('Weekly sync: release planning')).not.toBeInTheDocument())

    if (moved) moved.space = 'work'
    db.spaces = db.spaces.filter((s) => s.key !== 'side')
    db.revision += 1
    expect(await screen.findByRole('button', { name: 'Meetings shown: All spaces' }, WAIT)).toBeInTheDocument()
    expect(await screen.findAllByText('Weekly sync: release planning')).not.toHaveLength(0)
  })

  it('shows the empty state on a new install', async () => {
    renderApp('empty')
    expect(await screen.findByText('Your meetings will appear here. Start one with New recording.')).toBeInTheDocument()
  })

  it('makes a running recording unmistakable, pauses it and says so', async () => {
    const { user, db } = renderApp('recording', '#/meetings/9')
    const recorder = await screen.findByRole('region', { name: /^Recorder/ })
    const pause = await within(recorder).findByRole('button', { name: 'Pause recording' }, WAIT)
    expect(within(recorder).getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(document.title).toContain('Recording')
    expect(recorder).toHaveAccessibleName('Recorder: Microphone and computer audio')
    expect(await screen.findByText('Microphone and computer audio')).toBeInTheDocument()
    await user.click(pause)
    await within(recorder).findByRole('button', { name: 'Resume recording' }, WAIT)
    expect(within(recorder).getByRole('status')).toHaveTextContent('Recording paused')
    expect(db.recording?.state).toBe('paused')
  })

  it('announces when a recording starts and stops', async () => {
    const { user } = renderApp('empty')
    const recorder = await screen.findByRole('region', { name: /^Recorder/ })
    await user.click(await within(recorder).findByRole('button', { name: 'New recording' }))
    await waitFor(() => expect(within(recorder).getByRole('status')).toHaveTextContent('Recording started'), WAIT)
    await user.click(within(recorder).getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(within(recorder).getByRole('status')).toHaveTextContent('Recording stopped'), WAIT)
  })

  it('starts a recording at once, with the defaults from the settings, and opens it', async () => {
    const { user, db } = renderApp('empty')
    await user.click(await screen.findByRole('button', { name: 'New recording' }))
    await waitFor(() => expect(db.recording).not.toBeNull())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const meeting = db.meetings.at(-1)
    expect(meeting).toMatchObject({ space: db.settings.default_space, engine: db.settings.default_engine })
    await waitFor(() => expect(window.location.hash).toBe(`#/meetings/${meeting?.id}`))
  })

  it('sends a missing microphone to the recording settings', async () => {
    const { user } = renderApp('nomic')
    await user.click(await screen.findByRole('button', { name: 'Microphone not available' }, WAIT))
    expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeInTheDocument()
    expect(window.location.hash).toBe('#/settings/recording')
    expect(screen.getByText(/No devices listed: No microphone was found/)).toBeInTheDocument()
  })

  it('saves notes automatically and shows when they are saved', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    await openTab(user, 'Your notes')
    const editor = await screen.findByRole('textbox', { name: 'Your notes' })
    await user.type(editor, 'Check the dry run')
    await screen.findByText('Saved', undefined, WAIT)
    expect(db.meetings.find((m) => m.id === 1)?.note).toContain('Check the dry run')
  })

  it('creates a tag and assigns it', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    await user.click(await screen.findByRole('button', { name: /^(Add tags|Tags:)/ }))
    await user.type(screen.getByLabelText('Find or create a tag'), 'Retro')
    await user.click(screen.getByRole('button', { name: 'Create “Retro”' }))
    await waitFor(() => {
      const tag = db.tags.find((t) => t.name === 'Retro')
      expect(tag?.color).toBeNull()
      expect(db.meetings.find((m) => m.id === 1)?.tagIds).toContain(tag?.id)
    })
  })

  it('shows every meeting tag as a pill under the title, and the speakers with a rename', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    const meeting = db.meetings.find((m) => m.id === 1)
    if (!meeting) throw new Error('no meeting 1')
    const names = meeting.tagIds.map((id) => db.tags.find((t) => t.id === id)?.name ?? '')
    const pills = await screen.findByRole('list', { name: 'Tags' })
    expect(within(pills).getAllByRole('listitem').map((item) => item.textContent).sort()).toEqual([...names].sort())

    await user.click(screen.getByRole('button', { name: /^Tags: / }))
    const popover = screen.getByRole('dialog', { name: 'Tags for this meeting' })
    for (const tag of db.tags.filter((t) => !meeting.tagIds.includes(t.id)).slice(0, 4 - names.length)) {
      await user.click(within(popover).getByRole('checkbox', { name: tag.name }))
    }
    await waitFor(() => expect(within(pills).getAllByRole('listitem')).toHaveLength(4))
    expect(within(pills).queryByText(/^\+\d/)).not.toBeInTheDocument()
    await user.keyboard('{Escape}')

    const removed = names[0] ?? ''
    await user.click(within(pills).getByRole('button', { name: `Remove tag ${removed}` }))
    await waitFor(() => expect(within(pills).getAllByRole('listitem')).toHaveLength(3))
    expect(within(pills).queryByText(removed)).not.toBeInTheDocument()

    const speakers = db.meetings.find((m) => m.id === 1)?.speakers ?? []
    expect(speakers.length).toBeGreaterThan(0)
    expect(screen.getByText('Participants', { selector: 'dt' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Rename participants' }))
    const rename = screen.getByRole('dialog', { name: 'Rename participants' })
    expect(within(rename).getAllByRole('listitem')).toHaveLength(speakers.length)
    const [first] = within(rename).getAllByRole('button', { name: /^Rename / })
    if (!first) throw new Error('no speaker to rename')
    await user.click(first)
    await user.keyboard('{Escape}')
    expect(within(rename).queryByRole('textbox')).not.toBeInTheDocument()
    expect(rename).toBeInTheDocument()
  })

  it('filters by a tag picked from the search suggestions', async () => {
    const { user } = renderApp()
    await screen.findAllByText('Weekly sync: release planning')
    await user.type(screen.getByRole('searchbox', { name: 'Search meetings' }), 'vend')
    await user.click(await screen.findByRole('button', { name: 'Filter by the tag Vendor' }))
    const pill = await within(screen.getByRole('region', { name: 'Tags' })).findByRole('button', { name: /^Vendor/, pressed: true })
    expect(screen.getByRole('searchbox', { name: 'Search meetings' })).toHaveValue('')
    const list = screen.getByRole('region', { name: 'All meetings' })
    await waitFor(() => expect(within(list).queryByText('Weekly sync: release planning')).not.toBeInTheDocument())
    expect(within(list).getByText('Vendor demo: document search')).toBeInTheDocument()
    await user.click(pill)
    await within(list).findByText('Weekly sync: release planning')
  })

  it('filters by a tag clicked in the side menu and counts its meetings', async () => {
    const { user, db } = renderApp()
    await screen.findAllByText('Weekly sync: release planning')
    const tags = screen.getByRole('region', { name: 'Tags' })
    const row = (await within(tags).findAllByRole('button', { pressed: false }))[0]
    if (!row) throw new Error('no tag rows')
    const tag = db.tags.find((t) => row.textContent.startsWith(t.name))
    const tagged = db.meetings.filter((m) => tag && m.tagIds.includes(tag.id) && !m.archived_at).length
    expect(tagged).toBeGreaterThan(0)
    expect(row).toHaveAccessibleName(`${tag?.name}, ${tagged} ${tagged === 1 ? 'meeting' : 'meetings'}`)
    await user.click(await within(tags).findByRole('button', { name: /^Show all/ }))
    expect(within(tags).getAllByRole('button', { pressed: false }).length).toBeGreaterThan(4)
    expect(row).toHaveAttribute('aria-pressed', 'false')
    await user.click(row)
    expect(row).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText(`${tagged} ${tagged === 1 ? 'meeting' : 'meetings'}`, { selector: 'span' })).toBeInTheDocument()
    await user.click(row)
    expect(await screen.findByText('Recent meetings')).toBeInTheDocument()
  })

  it('closes a menu with Escape and gives focus back to its button', async () => {
    const { user } = renderApp('default', '#/meetings/1')
    const more = await screen.findByRole('button', { name: 'More actions' })
    await user.click(more)
    const menu = screen.getByRole('menu', { name: 'More actions' })
    expect(within(menu).getByRole('menuitem', { name: 'Copy…' })).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(within(menu).getByRole('menuitemradio', { name: 'Executive summary' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(more).toHaveFocus()
  })

  it('deletes a meeting after confirmation, with Undo before it is sent', async () => {
    const { user, db } = renderApp('default', '#/meetings/5')
    const more = await screen.findByRole('button', { name: 'More actions' })
    await user.click(more)
    await user.click(screen.getByRole('menuitem', { name: 'Delete…' }))
    const confirm = screen.getByRole('dialog', { name: 'Delete this meeting?' })
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(window.location.hash).toBe('#/'))
    const toast = screen.getByText(/deleted\.$/).closest('[role="status"]')
    if (!(toast instanceof HTMLElement)) throw new Error('no toast')
    const title = db.meetings.find((m) => m.id === 5)?.title ?? ''
    const list = screen.getByRole('region', { name: 'All meetings' })
    expect(within(list).queryByText(title)).not.toBeInTheDocument()

    await user.click(within(toast).getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(window.location.hash).toBe('#/meetings/5'))
    expect(await within(list).findByText(title)).toBeInTheDocument()
    expect(db.meetings.some((m) => m.id === 5)).toBe(true)

    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete…' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete this meeting?' })).getByRole('button', { name: 'Delete' }))
    expect(db.meetings.some((m) => m.id === 5)).toBe(true)
    // Closing the app sends what waits.
    await window.meetingNotes?.flushNotes()
    expect(db.meetings.some((m) => m.id === 5)).toBe(false)
  })

  it('keeps a meeting waiting for deletion hidden when Back leads to it', async () => {
    const { user } = renderApp('default', '#/meetings/5')
    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: 'Delete…' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete this meeting?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(window.location.hash).toBe('#/'))
    window.location.hash = '#/meetings/5'
    await waitFor(() => expect(window.location.hash).toBe('#/meetings/5'))
    expect(await screen.findByText('Pick a meeting from the list.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Your notes' })).not.toBeInTheDocument()
  })

  it('remembers whether the transcript is open', async () => {
    const { user } = renderApp('default', '#/meetings/1')
    const toggle = await screen.findByRole('button', { name: 'Transcript' })
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('complementary', { name: 'Transcript' })).toBeInTheDocument()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('complementary', { name: 'Transcript' })).not.toBeInTheDocument()
    stop?.()
    renderApp('default', '#/meetings/1')
    expect(await screen.findByRole('button', { name: 'Transcript' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('renames a speaker in the transcript', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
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

  it('adds a participant by hand, and makes two speakers one when they get the same name', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    const meeting = db.meetings.find((m) => m.id === 1)
    const people = await screen.findByRole('list', { name: 'Participants' }, WAIT)
    await user.click(screen.getByRole('button', { name: 'Add a participant' }))
    const add = screen.getByRole('dialog', { name: 'Add a participant' })
    await user.type(within(add).getByRole('textbox', { name: 'Name' }), 'Kari')
    await user.click(within(add).getByRole('button', { name: 'Add' }))
    expect(await within(people).findByText('Kari')).toBeInTheDocument()
    expect(meeting?.speakers.find((s) => s.display_name === 'Kari')?.added).toBe(true)

    // Speaker 1 was Kari all along: her lines go to the one name, and one pill is left.
    await user.click(screen.getByRole('button', { name: 'Rename participants' }))
    const rename = screen.getByRole('dialog', { name: 'Rename participants' })
    await user.click(within(rename).getByRole('button', { name: 'Rename Speaker 1' }))
    await user.type(within(rename).getByRole('textbox'), '{Control>}a{/Control}Kari{Enter}')
    await waitFor(() => expect(meeting?.speakers.some((s) => s.label === 'Speaker 1')).toBe(false))
    expect(meeting?.segments.some((s) => s.speaker === 'Speaker 1')).toBe(false)
    await waitFor(() => expect(within(people).getAllByText('Kari')).toHaveLength(1))

    // Someone added by hand goes without a question.
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Add a participant' }))
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Ola{Enter}')
    await user.click(await within(people).findByRole('button', { name: 'Remove Ola' }))
    await waitFor(() => expect(within(people).queryByText('Ola')).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog', { name: /^Remove/ })).not.toBeInTheDocument()
  })

  it('removes a speaker after asking, and puts its lines under others', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    const meeting = db.meetings.find((m) => m.id === 1)
    expect(meeting?.segments.some((s) => s.speaker === 'Speaker 1')).toBe(true)
    const people = await screen.findByRole('list', { name: 'Participants' }, WAIT)
    await user.click(within(people).getByRole('button', { name: 'Remove Speaker 1' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove “Speaker 1”?' })
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(within(people).queryByRole('button', { name: 'Remove Speaker 1' })).not.toBeInTheDocument())
    expect(meeting?.speakers.some((s) => s.label === 'Speaker 1')).toBe(false)
    expect(meeting?.segments.some((s) => s.speaker === 'Speaker 1')).toBe(false)
  })

  it('removes one speaker after asking, and never the user or “others”', async () => {
    const { user, db } = renderApp('default', '#/meetings/1')
    const people = await screen.findByRole('list', { name: 'Participants' }, WAIT)
    await user.click(within(people).getByRole('button', { name: 'Remove Speaker 2' }))
    expect(screen.queryByRole('button', { name: 'Remove me' })).not.toBeInTheDocument()
    const dialog = screen.getByRole('dialog', { name: 'Remove “Speaker 2”?' })
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(db.meetings.find((m) => m.id === 1)?.speakers.map((s) => s.label)).toEqual(['me', 'Speaker 1', 'others']))
    await waitFor(() => expect(within(people).queryByRole('button', { name: 'Remove Speaker 2' })).not.toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Remove others' })).not.toBeInTheDocument()
    expect(within(people).getByRole('button', { name: 'Remove Speaker 1' })).toBeInTheDocument()
  })

  it('saves a setting when the field is left and shows it saved', async () => {
    const { user, db } = renderApp('default', '#/settings/retention')
    const input = await screen.findByLabelText('Hours to keep audio')
    await user.clear(input)
    await user.type(input, '12')
    await user.tab()
    await within(screen.getByRole('region', { name: 'Audio retention' })).findByText('Saved')
    expect(db.settings.audio_retention_hours).toBe(12)
  })

  it('saves a choice at once', async () => {
    const { user, db } = renderApp('default', '#/settings/recording')
    await user.selectOptions(await screen.findByLabelText('Stop when the computer has been silent'), '10')
    await within(screen.getByRole('region', { name: 'Recording' })).findByText('Saved')
    expect(db.settings.stop_after_silence_min).toBe(10)
  })

  it('says so when the computer audio is not being recorded', async () => {
    const { db } = renderApp('recording', '#/meetings/9')
    if (db.recording) db.recording.systemSilent = true
    expect(
      await screen.findByText('Microphone only: computer audio is not being recorded', undefined, WAIT),
    ).toBeInTheDocument()
    expect(screen.getByRole('region', { name: /^Recorder/ })).toHaveAccessibleName(
      'Recorder: Microphone only: computer audio is not being recorded',
    )
  })

  it('gathers several deletes in one toast, and Undo brings them all back', async () => {
    const { user, db } = renderApp('default', '#/meetings/5')
    const remove = async () => {
      await user.click(await screen.findByRole('button', { name: 'More actions' }))
      await user.click(screen.getByRole('menuitem', { name: 'Delete…' }))
      await user.click(within(screen.getByRole('dialog', { name: 'Delete this meeting?' })).getByRole('button', { name: 'Delete' }))
    }
    await remove()
    await waitFor(() => expect(window.location.hash).toBe('#/'))
    window.location.hash = '#/meetings/4'
    await remove()
    const toast = await screen.findByText('2 meetings deleted.')
    const region = toast.closest<HTMLElement>('[role="status"]')
    if (!region) throw new Error('no toast')
    const undo = within(region).getByRole('button', { name: 'Undo' })
    await user.click(undo)
    expect(screen.queryByText(/deleted\.$/)).not.toBeInTheDocument()
    // The toast had focus; it now rests on the page, not on a hidden node.
    expect(screen.getByRole('main')).toHaveFocus()
    const list = screen.getByRole('region', { name: 'All meetings' })
    expect(await within(list).findByText('Kaffeprat om flytting')).toBeInTheDocument()
    await window.meetingNotes?.flushNotes()
    expect(db.meetings.some((m) => m.id === 4)).toBe(true)
    expect(db.meetings.some((m) => m.id === 5)).toBe(true)
  })

  it('moves focus into the narrow sidebar and back to its button', async () => {
    const media = mockWidth(760)
    try {
      const { user } = renderApp('default', '#/')
      const show = await screen.findByRole('button', { name: 'Show meetings' })
      expect(show).toHaveAttribute('aria-expanded', 'false')
      await user.click(show)
      expect(show).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByRole('searchbox', { name: 'Search meetings' })).toHaveFocus()
      expect(document.getElementById('main')).toHaveAttribute('inert')
      await user.keyboard('{Escape}')
      expect(show).toHaveAttribute('aria-expanded', 'false')
      expect(document.getElementById('main')).not.toHaveAttribute('inert')
      expect(show).toHaveFocus()

      await user.click(show)
      await user.click(screen.getByRole('button', { name: 'Meetings' }))
      expect(show).toHaveAttribute('aria-expanded', 'false')
      expect(show).toHaveFocus()

      await user.click(show)
      const list = screen.getByRole('region', { name: 'All meetings' })
      await user.click(await within(list).findByRole('button', { name: /^Weekly sync/ }))
      await waitFor(() => expect(window.location.hash).toBe('#/meetings/1'))
      const button = await screen.findByRole('button', { name: 'Show meetings' })
      expect(button).toHaveAttribute('aria-expanded', 'false')
      expect([button, screen.getByRole('main')]).toContain(document.activeElement)
    } finally {
      media.mockRestore()
    }
  })

  it('never shows the sidebar and the transcript overlay at once', async () => {
    const media = mockWidth(760)
    try {
      const { user } = renderApp('default', '#/meetings/1')
      const toggle = await screen.findByRole('button', { name: 'Transcript' })
      expect(screen.queryByRole('complementary', { name: 'Transcript' })).not.toBeInTheDocument()
      await user.click(toggle)
      expect(await screen.findByRole('complementary', { name: 'Transcript' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Show meetings' }))
      expect(screen.queryByRole('complementary', { name: 'Transcript' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Show meetings' })).toHaveAttribute('aria-expanded', 'true')
    } finally {
      media.mockRestore()
    }
  })

  it('opens the overlay transcript closed, and closes it with Escape or a click outside', async () => {
    const media = mockWidth(1000)
    try {
      const { user } = renderApp('default', '#/meetings/1')
      const toggle = await screen.findByRole('button', { name: 'Transcript' })
      expect(screen.queryByRole('complementary', { name: 'Transcript' })).not.toBeInTheDocument()
      await user.click(toggle)
      const drawer = await screen.findByRole('complementary', { name: 'Transcript' })
      await waitFor(() => expect(within(drawer).getByRole('button', { name: 'Close the transcript' })).toHaveFocus())

      // Escape in the rename field only leaves the field.
      await user.click(await within(drawer).findByRole('button', { name: 'Rename Speaker 1' }))
      expect(within(drawer).getByLabelText('New name for Speaker 1')).toHaveFocus()
      await user.keyboard('{Escape}')
      expect(within(drawer).queryByLabelText('New name for Speaker 1')).not.toBeInTheDocument()
      expect(screen.getByRole('complementary', { name: 'Transcript' })).toBeInTheDocument()
      within(drawer).getByRole('button', { name: 'Rename Speaker 1' }).focus()
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('complementary', { name: 'Transcript' })).not.toBeInTheDocument()
      expect(toggle).toHaveFocus()

      await user.click(toggle)
      await screen.findByRole('complementary', { name: 'Transcript' })
      await user.click(screen.getByRole('heading', { level: 1, name: /^Weekly sync/ }))
      expect(screen.queryByRole('complementary', { name: 'Transcript' })).not.toBeInTheDocument()
    } finally {
      media.mockRestore()
    }
  })

  it('leaves the page empty while a search finds nothing', async () => {
    renderApp('default', '#/?q=zebra')
    expect(await screen.findByText(/No meetings match/, undefined, WAIT)).toBeInTheDocument()
    expect(screen.queryByText('Pick a meeting from the list.')).not.toBeInTheDocument()
  })

  it('makes the meeting list one Tab stop and moves with the arrow keys', async () => {
    const { user } = renderApp('default', '#/meetings/1')
    const list = screen.getByRole('region', { name: 'All meetings' })
    const selected = await within(list).findByRole('button', { name: /^Weekly sync/ })
    const rows = within(list).getAllByRole('button')
    expect(rows.filter((row) => row.tabIndex === 0)).toEqual([selected])

    selected.focus()
    await user.keyboard('{ArrowDown}')
    const next = rows[rows.indexOf(selected) + 1]
    expect(next).toHaveFocus()
    expect(next).toHaveAttribute('tabindex', '0')
    expect(selected).toHaveAttribute('tabindex', '-1')
    await user.keyboard('{End}')
    expect(rows.at(-1)).toHaveFocus()
    await user.keyboard('{Home}')
    expect(rows[0]).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(rows[0]).toHaveFocus()
    await user.keyboard('{End}{Enter}')
    await waitFor(() => expect(window.location.hash).not.toBe('#/meetings/1'))
  })

  it('does not save a number outside its range, and says why', async () => {
    const { user, db } = renderApp('default', '#/settings/retention')
    const hours = await screen.findByLabelText('Hours to keep audio')
    const before = db.settings.audio_retention_hours
    await user.clear(hours)
    await user.type(hours, '99')
    expect(hours).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText(/Not saved\.$/)).toBeInTheDocument()
    await user.tab()
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(db.settings.audio_retention_hours).toBe(before)
    await user.clear(hours)
    await user.type(hours, '12')
    expect(hours).not.toHaveAttribute('aria-invalid')
    await user.tab()
    await waitFor(() => expect(db.settings.audio_retention_hours).toBe(12))
  })

  it('saves after how many silent minutes a call recording stops', async () => {
    const { user, db } = renderApp('default', '#/settings/recording')
    const stop = await screen.findByLabelText('Stop when the computer has been silent')
    expect(stop).toHaveValue('0')
    await user.selectOptions(stop, 'After 10 minutes')
    await waitFor(() => expect(db.settings.stop_after_silence_min).toBe(10))
  })

  it('names a silent-minutes value that is not one of the choices', async () => {
    const { db } = renderApp('default', '#/settings/recording')
    db.settings.stop_after_silence_min = 45
    const stop = await screen.findByLabelText('Stop when the computer has been silent')
    expect(within(stop).getByRole('option', { name: 'After 45 minutes', selected: true })).toBeInTheDocument()
  })
})
