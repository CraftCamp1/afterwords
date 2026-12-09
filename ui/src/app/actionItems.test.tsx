import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse, type RequestHandler } from 'msw'
import { MOCK_CONNECTION } from '../api/connection'
import { resetClient } from '../api/client'
import type { Scenario } from '../mocks/data'
import { createMockServer } from '../mocks/node'
import { App } from './App'
import { Providers } from './Providers'
import { createQueryClient } from './queryClient'
import { openTab } from './openTab'

let stop: (() => void) | null = null

beforeAll(() => {
  // jsdom has no pointer capture.
  HTMLElement.prototype.setPointerCapture = () => undefined
})

afterEach(() => {
  stop?.()
  stop = null
  window.location.hash = ''
  localStorage.clear()
})

function renderApp(hash: string, scenario: Scenario = 'default', ...overrides: RequestHandler[]) {
  const { server, db } = createMockServer(scenario)
  server.listen({ onUnhandledFrame: 'error' })
  server.use(...overrides)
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
  return { db, server, user: userEvent.setup() }
}

const WAIT = { timeout: 4000 }
const url = (path: string) => `${MOCK_CONNECTION.baseUrl}${path}`
const OVERDUE = 'Send the pilot plan to the steering group'
const NO_DATE = 'Ask the support team which exports customers use most'
const DONE = 'Try the list at 1024 pixels wide'

const pageTitle = () => screen.findByRole('heading', { level: 1, name: 'Action items' }, WAIT)
const group = (name: string | RegExp) => {
  const heading = screen.getByRole('heading', { level: 2, name })
  const section = heading.closest('section')
  if (!section) throw new Error('no group section')
  return section
}
const show = (state: string) => within(screen.getByRole('group', { name: 'Show' })).getByRole('button', { name: state })
const box = (task: string) => screen.getByRole('checkbox', { name: task })
const more = (task: string) => screen.getByRole('button', { name: `More: ${task}` })
const pick = async (user: ReturnType<typeof userEvent.setup>, task: string, entry: string) => {
  await user.click(more(task))
  await user.click(screen.getByRole('menuitem', { name: entry }))
}

describe('action items page', () => {
  it('groups open items by due, with a link back to each meeting', async () => {
    const { user } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)
    expect(show('Open')).toHaveAttribute('aria-pressed', 'true')

    const overdue = group(/^Overdue/)
    expect(within(overdue).getByRole('checkbox', { name: OVERDUE })).not.toBeChecked()
    expect(within(overdue).getByLabelText(`Due date for: ${OVERDUE} (overdue)`)).toBeInTheDocument()
    expect(within(group(/^No date/)).getByRole('checkbox', { name: NO_DATE })).toBeInTheDocument()
    expect(within(group(/^Later/)).getByRole('checkbox', { name: 'Send the receipts to the travel office' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /^Done/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: DONE })).not.toBeInTheDocument()

    const link = within(overdue).getByRole('link', { name: /^Steering group: rollout plan/ })
    expect(link).toHaveAttribute('href', '#/meetings/10')
    await user.click(link)
    await screen.findByRole('region', { name: 'Summary' }, WAIT)
    expect(window.location.hash).toBe('#/meetings/10')
  })

  it('keeps Done collapsed under All, and lists only done items under Done', async () => {
    const { user } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)

    await user.click(show('All'))
    const toggle = within(group(/^Done/)).getByRole('button', { name: /^Done/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('checkbox', { name: DONE })).not.toBeInTheDocument()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(box(DONE)).toBeChecked()

    await user.click(show('Done'))
    expect(box(DONE)).toBeChecked()
    expect(screen.queryByRole('checkbox', { name: OVERDUE })).not.toBeInTheDocument()
    expect(within(screen.getByRole('heading', { level: 2, name: /^Done/ })).queryByRole('button')).toBeNull()
  })

  it('ticks at once, keeps the item in place, and unticks it again', async () => {
    const { db, user } = renderApp('#/action-items')
    await pageTitle()
    await user.click(await screen.findByRole('checkbox', { name: OVERDUE }, WAIT))
    expect(box(OVERDUE)).toBeChecked()
    await waitFor(() => expect(db.actionItems.find((i) => i.task === OVERDUE)?.done).toBe(true))
    // Still in its group under Open, so it can be unticked from the keyboard.
    expect(within(group(/^Overdue/)).getByRole('checkbox', { name: OVERDUE })).toHaveFocus()

    await user.click(box(OVERDUE))
    expect(box(OVERDUE)).not.toBeChecked()
    await waitFor(() => expect(db.actionItems.find((i) => i.task === OVERDUE)?.done).toBe(false))
    expect(db.actionItems.find((i) => i.task === OVERDUE)?.done_at).toBeNull()

    await user.click(box(OVERDUE))
    await waitFor(() => expect(db.actionItems.find((i) => i.task === OVERDUE)?.done).toBe(true))
    // Another filter lets the ticked item go.
    await user.click(show('All'))
    await user.click(show('Open'))
    expect(screen.queryByRole('checkbox', { name: OVERDUE })).not.toBeInTheDocument()
  })

  it('rolls a refused tick back and says so', async () => {
    const { server, user } = renderApp('#/action-items')
    await pageTitle()
    server.use(http.patch(url('/meetings/:id/action-items/:itemId'), () => HttpResponse.json({ detail: 'disk full' }, { status: 503 })))
    await user.click(await screen.findByRole('checkbox', { name: OVERDUE }, WAIT))
    expect(await screen.findByRole('alert', {}, WAIT)).toHaveTextContent(/^Not saved/)
    await waitFor(() => expect(box(OVERDUE)).not.toBeChecked())
  })

  it('filters by owner', async () => {
    const { user } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)
    const owner = screen.getByRole('combobox', { name: 'Owner' })

    await user.selectOptions(owner, 'Speaker 1')
    expect(box(NO_DATE)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: OVERDUE })).not.toBeInTheDocument()

    await user.selectOptions(owner, 'No owner')
    expect(box('Send the receipts to the travel office')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: NO_DATE })).not.toBeInTheDocument()

    await user.selectOptions(owner, 'Everyone')
    expect(box(OVERDUE)).toBeInTheDocument()
  })

  it('offers only the owners with items under Open, Done or All, and keeps the one picked', async () => {
    const { user } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)
    const names = () => within(screen.getByRole('combobox', { name: 'Owner' })).getAllByRole('option').map((o) => o.textContent)
    expect(names()).toContain('Speaker 2')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Owner' }), 'Speaker 1')
    await user.click(show('Done'))
    // Speaker 1 has nothing done, but stays while picked; Speaker 2 has nothing done either.
    expect(names()).toContain('Speaker 1')
    expect(names()).not.toContain('Speaker 2')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Owner' }), 'Everyone')
    expect(names()).not.toContain('Speaker 1')
  })

  it('renames an owner on all their items, and takes another one off', async () => {
    const { user } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)
    const owner = () => screen.getByRole('combobox', { name: 'Owner' })
    const names = () => within(owner()).getAllByRole('option').map((o) => o.textContent)
    expect(screen.queryByRole('button', { name: /Rename or remove/ })).not.toBeInTheDocument()

    await user.selectOptions(owner(), 'Speaker 1')
    await user.click(screen.getByRole('button', { name: 'Rename or remove Speaker 1' }))
    const dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByRole('combobox', { name: 'New name' })
    await user.clear(field)
    await user.type(field, 'Kari')
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(owner()).toHaveValue('Kari'))
    expect(box(NO_DATE)).toBeInTheDocument()
    expect(names()).not.toContain('Speaker 1')

    await user.selectOptions(owner(), 'Speaker 2')
    await user.click(screen.getByRole('button', { name: 'Rename or remove Speaker 2' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove from all' }))
    await waitFor(() => expect(owner()).toHaveValue('*'))
    expect(names()).not.toContain('Speaker 2')
  })

  it('edits the task in its own column, and keeps the other columns as they are', async () => {
    const { db, user } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)
    await pick(user, OVERDUE, 'Edit')
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    const task = screen.getByRole('textbox', { name: 'Task' })
    expect(task).toHaveFocus()
    await user.clear(task)
    await user.type(task, 'Send the revised pilot plan{Enter}')

    const edited = await screen.findByRole('checkbox', { name: 'Send the revised pilot plan' }, WAIT)
    expect(edited).toBeInTheDocument()
    const saved = db.actionItems.find((i) => i.task === 'Send the revised pilot plan')
    expect(saved?.edited).toBe(true)
    await waitFor(() => expect(more('Send the revised pilot plan')).toHaveFocus())

    // Escape leaves the row as it was.
    await pick(user, 'Send the revised pilot plan', 'Edit')
    await user.type(screen.getByRole('textbox', { name: 'Task' }), ' now')
    await user.keyboard('{Escape}')
    expect(box('Send the revised pilot plan')).toBeInTheDocument()
  })

  it('keeps focus on an item whose new day moved it to another group', async () => {
    renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)
    fireEvent.change(screen.getByLabelText(new RegExp(`^Due date for: ${OVERDUE}`)), { target: { value: '' } })
    await waitFor(() => expect(within(group(/^No date/)).getByRole('button', { name: `More: ${OVERDUE}` })).toHaveFocus())
    expect(screen.queryByRole('heading', { name: /^Overdue/ })).not.toBeInTheDocument()
  })

  it('changes the person and the day on the row, and keeps what was said until a day is chosen', async () => {
    const { db, user } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: NO_DATE }, WAIT)
    const said = 'Update the release page with the new scope'
    // "Friday" was said: no day is set, and the words show in its place.
    expect(within(group(/^No date/)).getByRole('checkbox', { name: said })).toBeInTheDocument()
    const day = screen.getByLabelText(`Due date for: ${said}. Said in the meeting: Friday`)
    expect(day).toHaveValue('')

    const person = screen.getByRole('combobox', { name: `Person for: ${said}` })
    expect(person).toHaveValue('Speaker 2')
    await user.clear(person)
    await user.type(person, 'me{Enter}')
    await waitFor(() => expect(db.actionItems.find((i) => i.task === said)?.owner).toBe('me'))

    fireEvent.change(day, { target: { value: '2031-01-15' } })
    await waitFor(() => expect(within(group(/^Later/)).getByRole('checkbox', { name: said })).toBeInTheDocument())
    expect(db.actionItems.find((i) => i.task === said)?.due_date).toBe('2031-01-15')
    await waitFor(() => expect(more(said)).toHaveFocus())
  })

  it('keeps keys on the hidden date field from changing the day', async () => {
    const { db } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)
    const before = db.actionItems.find((i) => i.task === OVERDUE)?.due_date
    const day = screen.getByLabelText(`Due date for: ${OVERDUE} (overdue)`)
    day.focus()
    expect(fireEvent.keyDown(day, { key: 'ArrowUp' })).toBe(false)
    expect(fireEvent.keyDown(day, { key: 'Backspace' })).toBe(false)
    expect(fireEvent.keyDown(day, { key: 'Tab' })).toBe(true)
    expect(day).toHaveValue(before)
    expect(db.actionItems.find((i) => i.task === OVERDUE)?.due_date).toBe(before)
  })

  it('deletes an item after confirming', async () => {
    const { db, user } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)
    await pick(user, OVERDUE, 'Delete')
    const confirm = screen.getByRole('dialog', { name: 'Delete this action item?' })
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(box(OVERDUE)).toBeInTheDocument()

    await pick(user, OVERDUE, 'Delete')
    await user.click(within(screen.getByRole('dialog', { name: 'Delete this action item?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: OVERDUE })).not.toBeInTheDocument())
    expect(db.actionItems.some((i) => i.task === OVERDUE)).toBe(false)
    expect(screen.getByText('Action item deleted.')).toHaveAttribute('role', 'status')
    // Its group went with it, so focus lands on the page title.
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Action items' })).toHaveFocus())
  })

  it('fills in when the service takes items from older summaries after the start', async () => {
    const { db } = renderApp('#/action-items')
    await pageTitle()
    await screen.findByRole('checkbox', { name: OVERDUE }, WAIT)
    const taken = db.actionItems.find((i) => i.task === NO_DATE)
    if (!taken) throw new Error('no item')
    db.actionItems.push({ ...taken, id: 99, task: 'Taken after the start' })
    db.revision += 1
    expect(await screen.findByRole('checkbox', { name: 'Taken after the start' }, { timeout: 6000 })).toBeInTheDocument()
  })

  it('widens a column from the keyboard and keeps the width', async () => {
    const { user } = renderApp('#/action-items')
    const handle = await screen.findByRole('separator', { name: 'Width of the Owner column' })
    expect(handle).toHaveAttribute('aria-valuenow', '116')

    handle.focus()
    await user.keyboard('{ArrowLeft}')
    expect(handle).toHaveAttribute('aria-valuenow', '132')
    expect(window.localStorage.getItem('meetingnotes.actionItemColumns')).toContain('"owner":132')

    await user.dblClick(handle)
    expect(handle).toHaveAttribute('aria-valuenow', '116')
  })

  it('says plainly when there is nothing', async () => {
    renderApp('#/action-items', 'empty')
    await pageTitle()
    expect(await screen.findByText(/^No action items yet\./, {}, WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Owner' })).not.toBeInTheDocument()
  })
})

describe('action items in the sidebar', () => {
  it('shows the open count and opens the page', async () => {
    const { db, user } = renderApp('#/meetings/1')
    const entry = await screen.findByRole('button', { name: /^Action items/ }, WAIT)
    const open = db.actionItems.filter((i) => !i.done).length
    await waitFor(() => expect(entry).toHaveTextContent(`${open} open`))
    expect(entry).not.toHaveAttribute('aria-current')
    await user.click(entry)
    await pageTitle()
    expect(window.location.hash).toBe('#/action-items')
    expect(entry).toHaveAttribute('aria-current', 'page')
  })
})

describe('action items on a meeting', () => {
  const block = () => screen.findByRole('region', { name: 'Action items' }, WAIT)

  it('lists the items in summary order and hides the summary section they came from', async () => {
    renderApp('#/meetings/1')
    await openTab(null, /^Action items/)
    const items = await block()
    await within(items).findByRole('checkbox', { name: 'Write the migration checklist' }, WAIT)
    expect(within(items).getAllByRole('checkbox')).toHaveLength(3)
    expect(within(items).getAllByRole('checkbox')[1]).toHaveAccessibleName(NO_DATE)
    expect(within(items).queryByRole('link', { name: /Weekly sync/ })).not.toBeInTheDocument()
    expect(within(items).getByRole('link', { name: 'All action items' })).toHaveAttribute('href', '#/action-items')

    await openTab(null, 'Summary')
    const summary = screen.getByRole('region', { name: 'Summary' })
    expect(within(summary).getByRole('heading', { name: 'Decisions' })).toBeInTheDocument()
    expect(within(summary).queryByRole('heading', { name: 'Action items' })).not.toBeInTheDocument()
    expect(within(summary).queryByText(/Write the migration checklist/)).not.toBeInTheDocument()
  })

  it('keeps the summary whole while the items are loading or could not be loaded', async () => {
    renderApp('#/meetings/1', 'default', http.get(url('/action-items'), () => delay('infinite')))
    const summary = await screen.findByRole('region', { name: 'Summary' }, WAIT)
    expect(within(summary).getByRole('heading', { name: 'Action items' })).toBeInTheDocument()
    stop?.()
    stop = null

    renderApp('#/meetings/1', 'default', http.get(url('/action-items'), () => HttpResponse.json({ detail: 'disk full' }, { status: 503 })))
    await openTab(null, /^Action items/)
    const items = await block()
    expect(await within(items).findByText('Action items could not be loaded', {}, WAIT)).toBeInTheDocument()
    await openTab(null, 'Summary')
    const failed = screen.getByRole('region', { name: 'Summary' })
    expect(within(failed).getByRole('heading', { name: 'Action items' })).toBeInTheDocument()
    expect(within(failed).getByText(/Write the migration checklist/)).toBeInTheDocument()
  })

  it('keeps the summary whole when a search hit is in its action items', async () => {
    renderApp('#/meetings/1?q=release+page')
    await openTab(null, /^Action items/)
    const items = await block()
    await within(items).findByRole('checkbox', { name: 'Write the migration checklist' }, WAIT)
    await openTab(null, 'Summary')
    const summary = screen.getByRole('region', { name: 'Summary' })
    expect(within(summary).getByRole('heading', { name: 'Action items' })).toBeInTheDocument()
    expect(summary).toHaveTextContent('Update the release page with the new scope')
    expect(within(summary).getAllByText('page', { selector: 'mark' }).length).toBeGreaterThan(0)
  })

  it('keeps the summary whole when its section is more than a list', async () => {
    renderApp('#/meetings/4')
    await openTab(null, /^Action items/)
    await block()
    await openTab(null, 'Summary')
    const summary = screen.getByRole('region', { name: 'Summary' })
    expect(within(summary).getByRole('heading', { name: 'Action items' })).toBeInTheDocument()
  })

  it('adds an item by hand and ticks it', async () => {
    const { db, user } = renderApp('#/meetings/1')
    await openTab(user, /^Action items/)
    const items = await block()
    await within(items).findByRole('checkbox', { name: 'Write the migration checklist' }, WAIT)
    await user.click(within(items).getByRole('button', { name: 'Add action item' }))
    const form = within(items).getByRole('form', { name: 'Add an action item' })

    await user.click(within(form).getByRole('button', { name: 'Add' }))
    expect(within(form).getByRole('alert')).toHaveTextContent('Write the task.')

    await user.type(within(form).getByRole('textbox', { name: 'Task' }), 'Share the checklist with the team')
    fireEvent.change(within(form).getByLabelText('Due date'), { target: { value: '2026-12-24' } })
    await user.click(within(form).getByRole('button', { name: 'Add' }))

    const added = await within(items).findByRole('checkbox', { name: 'Share the checklist with the team' }, WAIT)
    expect(within(items).getAllByRole('checkbox').at(-1)).toBe(added)
    expect(added.closest('li')).toHaveTextContent('Added by hand')
    const saved = db.actionItems.find((i) => i.task === 'Share the checklist with the team')
    expect(saved).toMatchObject({ meeting_id: 1, source: 'manual', owner: null, due_date: '2026-12-24' })
    await waitFor(() => expect(within(items).getByRole('button', { name: 'Add action item' })).toHaveFocus())

    await user.click(added)
    await waitFor(() => expect(db.actionItems.find((i) => i.id === saved?.id)?.done).toBe(true))
  })

  it('tells a meeting without items how to add one', async () => {
    renderApp('#/meetings/3')
    await openTab(null, /^Action items/)
    const items = await block()
    expect(await within(items).findByText(/names no action items|show here/, {}, WAIT)).toBeInTheDocument()
    expect(within(items).queryByRole('checkbox')).not.toBeInTheDocument()
  })
})

describe('deleting several action items', () => {
  it('deletes the selected items after asking, and leaves the rest', async () => {
    const { user, db } = renderApp('#/action-items')
    await pageTitle()
    await waitFor(() => box(OVERDUE))
    const before = db.actionItems.length
    await user.click(screen.getByRole('button', { name: 'Select several' }))
    const bar = screen.getByRole('group', { name: 'Selected action items' })
    expect(within(bar).getByRole('button', { name: 'Delete' })).toBeDisabled()
    await user.click(box(`Select: ${OVERDUE}`))
    await user.click(box(`Select: ${NO_DATE}`))
    expect(within(bar).getByRole('status')).toHaveTextContent('2 selected')
    await user.click(within(bar).getByRole('button', { name: 'Delete' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Delete 2 action items?' })).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(db.actionItems).toHaveLength(before - 2))
    expect(db.actionItems.some((i) => i.task === OVERDUE || i.task === NO_DATE)).toBe(false)
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Selected action items' })).not.toBeInTheDocument())
    expect(screen.queryByRole('checkbox', { name: OVERDUE })).not.toBeInTheDocument()
  })

  it('selects everything shown, and Cancel deletes nothing', async () => {
    const { user, db } = renderApp('#/action-items')
    await pageTitle()
    await waitFor(() => box(OVERDUE))
    const before = db.actionItems.length
    await user.click(screen.getByRole('button', { name: 'Select several' }))
    const bar = screen.getByRole('group', { name: 'Selected action items' })
    await user.click(within(bar).getByRole('button', { name: 'Select all' }))
    expect(screen.getAllByRole('checkbox').every((c) => (c as HTMLInputElement).checked)).toBe(true)
    await user.click(within(bar).getByRole('button', { name: 'Cancel' }))
    expect(db.actionItems).toHaveLength(before)
    expect(more(OVERDUE)).toBeInTheDocument()
  })
})
