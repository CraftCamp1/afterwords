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
  it('keeps the text when it cannot be saved, and gives it up on Escape', async () => {
    const { db, user } = renderApp('#/meetings/1')
    const summary = await screen.findByRole('region', { name: 'Summary' }, WAIT)
    await user.click(await within(summary).findByRole('button', { name: 'Edit the summary' }, WAIT))
    // A newer version came meanwhile, as after Redo summary.
    const latest = db.summaries.filter((s) => s.meeting_id === 1).at(-1)
    if (!latest) throw new Error('no summary')
    db.summaries.push({ ...latest, id: Math.max(...db.summaries.map((s) => s.id)) + 1 })
    const editor = within(summary).getByRole('textbox', { name: 'Summary text' })
    await user.type(editor, ' More.')
    await user.tab()

    expect(await within(summary).findByRole('alert', undefined, WAIT)).toHaveTextContent(/newer version/)
    expect(editor).toHaveValue(`${latest.body_markdown} More.`)
    await user.click(editor)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(within(summary).queryByRole('textbox')).not.toBeInTheDocument())
  })

  it('opens the text on a click and saves by itself, as one new version', async () => {
    const { db, user } = renderApp('#/meetings/1')
    const summary = await screen.findByRole('region', { name: 'Summary' }, WAIT)
    const before = db.summaries.filter((s) => s.meeting_id === 1).length
    await user.click(await within(summary).findByText(/went through what is left/, undefined, WAIT))
    const editor = within(summary).getByRole('textbox', { name: 'Summary text' })
    expect(within(summary).queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    await user.clear(editor)
    await user.type(editor, 'A shorter summary written by hand.')

    // Saved while the field is still open.
    await waitFor(() => expect(db.summaries.at(-1)?.body_markdown).toBe('A shorter summary written by hand.'), WAIT)
    await user.type(editor, ' And more.')
    await user.tab()

    expect(await within(summary).findByText('A shorter summary written by hand. And more.', undefined, WAIT)).toBeInTheDocument()
    await waitFor(() => expect(within(summary).queryByRole('textbox')).not.toBeInTheDocument())
    const versions = db.summaries.filter((s) => s.meeting_id === 1)
    expect(versions).toHaveLength(before + 1)
    expect(versions.at(-1)?.engine).toBe('edited')
  })

  it('opens from the pencil too, and stores nothing when nothing was changed', async () => {
    const { db, user } = renderApp('#/meetings/1')
    const summary = await screen.findByRole('region', { name: 'Summary' }, WAIT)
    const before = db.summaries.length
    await user.click(await within(summary).findByRole('button', { name: 'Edit the summary' }, WAIT))
    expect(within(summary).getByRole('textbox', { name: 'Summary text' })).toHaveFocus()
    await user.keyboard('{Escape}')

    await waitFor(() => expect(within(summary).queryByRole('textbox')).not.toBeInTheDocument())
    expect(db.summaries).toHaveLength(before)
    expect(within(summary).getByRole('button', { name: 'Edit the summary' })).toHaveFocus()
  })
})
