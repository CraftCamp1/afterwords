import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetClient } from '../api/client'
import { createMockServer } from '../mocks/node'
import { App } from './App'
import { openTab } from './openTab'
import { Providers } from './Providers'
import { createQueryClient } from './queryClient'

let stop: (() => void) | null = null

afterEach(() => {
  stop?.()
  stop = null
  window.location.hash = ''
  localStorage.clear()
})

function renderApp(hash: string, prepare?: (db: ReturnType<typeof createMockServer>['db']) => void) {
  const { server, db } = createMockServer('default')
  prepare?.(db)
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

const block = () => screen.getByRole('region', { name: 'Decisions' })
const EXPORT_LINE = 'The export dialog moves to the next release.'
const MIGRATION_LINE = 'The note migration runs in week 1, before any new features.'

describe('the decision log on a meeting', () => {
  it('asks for a series first, then logs the lines the person confirms', async () => {
    const { user, db } = renderApp('#/meetings/1')
    await openTab(user, 'Decisions')
    expect(within(block()).getByText(/^Put the meeting in a series/)).toBeInTheDocument()
    await user.click(within(block()).getByRole('button', { name: 'Meeting series: none' }))
    await user.click(screen.getByRole('menuitem', { name: 'New series…' }))
    await user.type(screen.getByRole('textbox', { name: 'Name of the series' }), 'Customer X{Enter}')
    await within(block()).findByRole('button', { name: 'Meeting series: Customer X' })
    expect(db.meetings.find((m) => m.id === 1)?.series_id).toBe(db.series[0]?.id)

    const first = await within(block()).findByRole('group', { name: EXPORT_LINE })
    expect(within(block()).getByText('Nothing yet. Nothing goes in the log until you add it.')).toBeInTheDocument()
    expect(within(first).getByRole('combobox', { name: 'About' })).toHaveValue('')
    await user.click(within(first).getByRole('button', { name: 'Add to the log' }))
    await within(block()).findByRole('button', { name: `Remove from the log: ${EXPORT_LINE}` })
    expect(db.decisions.map((d) => [d.number, d.status, d.title])).toEqual([[1, 'agreed', EXPORT_LINE]])

    const second = within(block()).getByRole('group', { name: MIGRATION_LINE })
    await user.click(within(second).getByRole('button', { name: 'Not a decision' }))
    await user.click(await within(block()).findByRole('button', { name: `Ask again about: ${MIGRATION_LINE}` }))
    await within(block()).findByRole('group', { name: MIGRATION_LINE })

    await user.click(within(block()).getByRole('button', { name: `Remove from the log: ${EXPORT_LINE}` }))
    await within(block()).findByRole('group', { name: EXPORT_LINE })
    expect(db.decisions).toHaveLength(0)
  })

  it('suggests the earlier decision a line changes, and adds one typed by hand', async () => {
    const { user, db } = renderApp('#/meetings/1', (db) => {
      db.series.push({ id: 900, name: 'Release' })
      const meeting = db.meetings.find((m) => m.id === 1)
      if (meeting) meeting.series_id = 900
      db.decisions.push({
        id: 901,
        series_id: 900,
        number: 1,
        title: 'The export dialog ships in the March release.',
        status: 'agreed',
        versions: [
          { id: 902, decision_id: 901, meeting_id: 2, kind: 'agreed', text: 'The export dialog ships in the March release.', person: null, decided_on: '2026-11-20' },
        ],
      })
    })
    await openTab(user, 'Decisions')
    const line = await within(block()).findByRole('group', { name: EXPORT_LINE })
    expect(within(line).getByText('Looks like a change to D-1 The export dialog ships in the March release.')).toBeInTheDocument()
    await waitFor(() => expect(within(line).getByRole('combobox', { name: 'About' })).toHaveValue('901'))
    expect(within(line).getByRole('combobox', { name: 'What happened to it' })).toHaveValue('changed')
    await user.click(within(line).getByRole('button', { name: 'Add to the log' }))
    await waitFor(() => expect(db.decisions[0]?.status).toBe('changed'))
    expect(db.decisions[0]?.versions.map((v) => v.kind)).toEqual(['changed', 'agreed'])

    await user.click(within(block()).getByRole('button', { name: 'Add a decision' }))
    const form = within(block()).getByRole('form', { name: 'Add a decision' })
    await user.type(within(form).getByRole('textbox', { name: 'What was decided' }), 'The export dialog is cancelled.')
    await user.type(within(form).getByRole('textbox', { name: 'Who decided (optional)' }), 'Kari')
    await user.selectOptions(within(form).getByRole('combobox', { name: 'About' }), '901')
    await user.selectOptions(within(form).getByRole('combobox', { name: 'What happened to it' }), 'dropped')
    await user.click(within(form).getByRole('button', { name: 'Add to the log' }))
    await waitFor(() => expect(db.decisions[0]?.status).toBe('dropped'))
    expect(db.decisions[0]?.versions[0]).toMatchObject({ kind: 'dropped', person: 'Kari', meeting_id: 1 })
    expect(within(block()).queryByRole('form')).not.toBeInTheDocument()
  })
})
