import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetClient } from '../api/client'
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
  return { db, user: userEvent.setup() }
}

const WAIT = { timeout: 4000 }

describe('editing the summary', () => {
  it('opens the text on a click and saves it as a new version', async () => {
    const { db, user } = renderApp('#/meetings/1')
    const summary = await screen.findByRole('region', { name: 'Summary' }, WAIT)
    const before = db.summaries.filter((s) => s.meeting_id === 1).length
    await user.click(await within(summary).findByText(/went through what is left/, undefined, WAIT))
    const editor = within(summary).getByRole('textbox', { name: 'Summary text' })
    await user.clear(editor)
    await user.type(editor, 'A shorter summary written by hand.')
    await user.click(within(summary).getByRole('button', { name: 'Save' }))

    expect(await within(summary).findByText('A shorter summary written by hand.', undefined, WAIT)).toBeInTheDocument()
    await waitFor(() => expect(within(summary).queryByRole('textbox')).not.toBeInTheDocument())
    const versions = db.summaries.filter((s) => s.meeting_id === 1)
    expect(versions).toHaveLength(before + 1)
    expect(versions.at(-1)?.engine).toBe('edited')
  })

  it('leaves the summary as it was on Cancel, and opens from the pencil too', async () => {
    const { db, user } = renderApp('#/meetings/1')
    const summary = await screen.findByRole('region', { name: 'Summary' }, WAIT)
    const before = db.summaries.length
    await user.click(await within(summary).findByRole('button', { name: 'Edit the summary' }, WAIT))
    await user.type(within(summary).getByRole('textbox', { name: 'Summary text' }), ' More.')
    await user.click(within(summary).getByRole('button', { name: 'Cancel' }))

    expect(within(summary).queryByRole('textbox')).not.toBeInTheDocument()
    expect(db.summaries).toHaveLength(before)
  })
})
