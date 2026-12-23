import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetClient } from '../api/client'
import type { MockDb } from '../mocks/data'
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
})

function renderApp(hash: string, change: (db: MockDb) => void = () => undefined) {
  const { server, db } = createMockServer('standup')
  change(db)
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

/** Meeting 1 in a series with one earlier meeting that left an open item. */
const inSeries = (db: MockDb) => {
  const now = db.meetings.find((m) => m.id === 1)
  const before = db.meetings.find((m) => m.id !== 1 && m.started_at < (now?.started_at ?? '') && db.actionItems.some((i) => i.meeting_id === m.id && !i.done))
  if (!before) throw new Error('no earlier meeting with an open item')
  for (const m of db.meetings) m.series_id = m.id === 1 || m.id === before.id ? 90 : null
  return before
}

describe('since last time', () => {
  it('is folded under a summary, and ticks what an earlier meeting left', async () => {
    let task = ''
    const { db, user } = renderApp('#/meetings/1', (d) => {
      const before = inSeries(d)
      task = d.actionItems.find((i) => i.meeting_id === before.id && !i.done)?.task ?? ''
    })
    const toggle = await screen.findByRole('button', { name: /^Since last time/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    const list = within(screen.getByRole('list', { name: 'Open action items from earlier meetings' }))
    const box = list.getByRole('checkbox', { name: `Done: ${task}` })
    await user.click(box)
    await waitFor(() => expect(db.actionItems.find((i) => i.task === task)?.done).toBe(true))
    // It stays, so it can be unticked.
    expect(list.getByRole('checkbox', { name: `Done: ${task}` })).toBeChecked()
    await user.click(list.getByRole('checkbox', { name: `Done: ${task}` }))
    await waitFor(() => expect(db.actionItems.find((i) => i.task === task)?.done).toBe(false))
  })

  it('is open before there is a summary', async () => {
    renderApp('#/meetings/1', (d) => {
      inSeries(d)
      d.summaries = d.summaries.filter((s) => s.meeting_id !== 1)
    })
    expect(await screen.findByRole('button', { name: /^Since last time/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it('links to the decisions an earlier meeting left', async () => {
    renderApp('#/meetings/3', (d) => {
      // The other way round: meeting 1 has decisions nobody has answered.
      const now = d.meetings.find((m) => m.id === 1)
      if (!now) throw new Error('no meeting 1')
      const before = d.meetings.find((m) => m.id === 3)
      if (!before) throw new Error('no meeting 3')
      ;[now.started_at, before.started_at] = [before.started_at, now.started_at]
    })
    const link = await screen.findByRole('link', { name: /^Go through 2 decisions from/, hidden: true })
    expect(link).toHaveAttribute('href', '#/meetings/1?tab=decisions')
  })

  it('does not show without a series, or for the first meeting of one', async () => {
    renderApp('#/meetings/3')
    await screen.findByRole('button', { name: /^Series:/ })
    await waitFor(() => expect(screen.queryByText('Since last time')).not.toBeInTheDocument())
  })
})
