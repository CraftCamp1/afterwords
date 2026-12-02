import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { resetClient } from '../api/client'
import { MOCK_CONNECTION } from '../api/connection'
import { CLOUD_NOTICE } from '../lib/engines'
import type { Scenario } from '../mocks/data'
import { createMockServer } from '../mocks/node'
import { App } from './App'
import { Providers } from './Providers'
import { createQueryClient } from './queryClient'

// The UI must not claim to know more than the service told it, and must not lose typed notes.

let stop: (() => void) | null = null

afterEach(() => {
  stop?.()
  stop = null
  window.location.hash = ''
})

const url = (path: string) => `${MOCK_CONNECTION.baseUrl}${path}`

type Handlers = Parameters<ReturnType<typeof createMockServer>['server']['use']>

function renderApp(scenario: Scenario, hash: string, ...overrides: Handlers) {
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
  return { server, db, user: userEvent.setup() }
}

describe('when the service is slow or down', () => {
  it('does not say "Not recording" before the service has answered', async () => {
    renderApp('recording', '#/', http.get(url('/events/state'), () => delay('infinite')))
    await screen.findByText(/\d+ meetings?$/)
    expect(within(screen.getByRole('banner')).queryByText('Not recording')).not.toBeInTheDocument()
  })

  it('does not keep showing a live recording once the service stops answering', async () => {
    const { server } = renderApp('recording', '#/')
    const bar = await screen.findByRole('banner')
    await within(bar).findByText('Recording')
    server.use(http.get(url('/events/state'), () => HttpResponse.error()))
    await within(bar).findByText(/not reachable/, undefined, { timeout: 3000 })
    expect(bar).toHaveTextContent('It was recording when last heard from')
    expect(within(bar).queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument()
  })

  it('reloads the list when the service answers again', async () => {
    const { server, db } = renderApp('default', '#/')
    await screen.findByText('Weekly sync: release planning')
    server.use(http.get(url('/events/state'), () => HttpResponse.error()))
    await within(screen.getByRole('banner')).findByText(/not reachable/, undefined, { timeout: 3000 })
    for (const m of db.meetings) if (m.id === 1) m.title = 'Renamed while the service was away'
    server.resetHandlers()
    await screen.findByText('Renamed while the service was away', undefined, { timeout: 3000 })
  })

  it('keeps notes typed while saving fails when switching tabs', async () => {
    const { server, user } = renderApp('default', '#/meetings/1')
    server.use(http.put(url('/meetings/:id/note'), () => HttpResponse.json({ detail: 'disk full' }, { status: 500 })))
    await user.click(await screen.findByRole('tab', { name: 'My notes' }))
    await user.type(screen.getByRole('textbox', { name: 'My notes' }), 'Do not lose this')
    await screen.findByText('Not saved', undefined, { timeout: 3000 })
    await user.click(screen.getByRole('tab', { name: 'Summary' }))
    await user.click(screen.getByRole('tab', { name: 'My notes' }))
    await waitFor(() => expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'My notes' }).value).toContain('Do not lose this'))
  })

  it('keeps the newest text when a save is in flight during a tab switch and a refetch', async () => {
    const { server, db, user } = renderApp('default', '#/meetings/1')
    // Holds the save back, then falls through to the mock handler, which stores it.
    server.use(
      http.put(url('/meetings/:id/note'), async () => {
        await delay(600)
      }),
    )
    await user.click(await screen.findByRole('tab', { name: 'My notes' }))
    await user.type(screen.getByRole('textbox', { name: 'My notes' }), ' newest line')
    await screen.findByText('Saving…', undefined, { timeout: 3000 })
    db.revision += 1
    await user.click(screen.getByRole('tab', { name: 'Summary' }))
    await user.click(screen.getByRole('tab', { name: 'My notes' }))
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'My notes' }).value).toContain('newest line')
    await screen.findByText('Saved', undefined, { timeout: 3000 })
    await new Promise((resolve) => setTimeout(resolve, 1200))
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'My notes' }).value).toContain('newest line')
    expect(db.meetings.find((m) => m.id === 1)?.note).toContain('newest line')
  })
})

describe('meetings that change elsewhere', () => {
  it('leaves a meeting that was deleted elsewhere and says so', async () => {
    const { db } = renderApp('default', '#/meetings/5')
    await screen.findByRole('heading', { name: /Kaffeprat/ })
    db.meetings = db.meetings.filter((m) => m.id !== 5)
    db.revision += 1
    await screen.findByText(/no longer there/, undefined, { timeout: 3000 })
    expect(window.location.hash).toBe('#/')
  })

  it('drops a tag filter when that tag is deleted', async () => {
    const { db, user } = renderApp('default', '#/')
    const sidebar = await screen.findByRole('navigation', { name: 'Meetings and settings' })
    await user.click(await within(sidebar).findByRole('button', { name: /^Vendor/ }))
    await waitFor(() => expect(screen.queryByText('Weekly sync: release planning')).not.toBeInTheDocument())
    db.tags = db.tags.filter((t) => t.name !== 'Vendor')
    db.revision += 1
    await screen.findByText('Weekly sync: release planning', undefined, { timeout: 3000 })
  })
})

describe('engines and failures', () => {
  it('says what a retry sends with the engine the failed job used', async () => {
    const { db } = renderApp('default', '#/meetings/3')
    for (const job of db.jobs) if (job.meeting_id === 3) job.engine = 'claude'
    const status = await screen.findByRole('region', { name: 'Status' })
    expect(within(status).getByText(CLOUD_NOTICE)).toBeInTheDocument()
  })

  it('offers another try with an engine choice after a failed redo', async () => {
    const { db, user } = renderApp('default', '#/meetings/8')
    const status = await screen.findByRole('region', { name: 'Status' })
    const engine = within(status).getByRole<HTMLSelectElement>('combobox', { name: 'Engine for the new try' })
    expect(engine.value).toBe('ollama')
    expect(within(status).queryByText(CLOUD_NOTICE)).not.toBeInTheDocument()
    await user.selectOptions(engine, 'claude')
    expect(within(status).getByText(CLOUD_NOTICE)).toBeInTheDocument()
    await user.click(within(status).getByRole('button', { name: 'Try again' }))
    await waitFor(() => {
      const last = db.jobs.filter((j) => j.meeting_id === 8).at(-1)
      expect([last?.kind, last?.engine]).toEqual(['redo', 'claude'])
    })
  })

  it('does not start a recording before the settings are loaded', async () => {
    const { user } = renderApp(
      'default',
      '#/',
      http.get(url('/settings'), () => HttpResponse.json({ detail: 'settings file is broken' }, { status: 500 })),
    )
    await user.click(await screen.findByRole('button', { name: 'New recording' }))
    const dialog = screen.getByRole('dialog', { name: 'New recording' })
    expect(await within(dialog).findByText(/settings could not be loaded/, undefined, { timeout: 3000 })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Start recording' })).toBeDisabled()
  })

  it('keeps a title that could not be saved, with the reason', async () => {
    const { user } = renderApp(
      'default',
      '#/meetings/1',
      http.patch(url('/meetings/:id'), () => HttpResponse.json({ detail: 'database is locked' }, { status: 500 })),
    )
    await user.click(await screen.findByRole('button', { name: 'Weekly sync: release planning' }))
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Title' })
    await user.clear(field)
    await user.type(field, 'A better title{Enter}')
    expect(await screen.findByText(/Title not saved: Database is locked/)).toBeInTheDocument()
    expect(field.value).toBe('A better title')
  })

  it('shows a failed tag change in the tag popover', async () => {
    const { user } = renderApp(
      'default',
      '#/meetings/1',
      http.put(url('/meetings/:id/tags/:tagId'), () => HttpResponse.json({ detail: 'database is locked' }, { status: 500 })),
    )
    await user.click(await screen.findByRole('button', { name: 'Tag' }))
    const popover = screen.getByRole('dialog', { name: 'Tags for this meeting' })
    await user.click(within(popover).getByRole('checkbox', { name: 'Hiring' }))
    expect(await within(popover).findByText(/The tag was not changed: Database is locked/)).toBeInTheDocument()
  })
})
