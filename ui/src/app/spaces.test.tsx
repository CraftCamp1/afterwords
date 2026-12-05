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

function renderSettings() {
  const { server, db } = createMockServer('default')
  server.listen({ onUnhandledFrame: 'error' })
  resetClient()
  window.location.hash = '#/settings/spaces'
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

const section = () => screen.findByRole('region', { name: 'Spaces' })
const row = (within_: HTMLElement, name: string) => {
  const item = within(within_).getByText(name, { selector: 'p' }).closest('li')
  if (!item) throw new Error(`no row for ${name}`)
  return item
}

describe('Spaces in Settings', () => {
  it('lists each space with what it holds, its folder and which is the default', async () => {
    const { db } = renderSettings()
    const spaces = await section()
    const work = await waitFor(() => row(spaces, 'Work'))
    const meetings = db.meetings.filter((m) => m.space === 'work').length
    expect(work).toHaveTextContent('Default')
    expect(work).toHaveTextContent(`${meetings} meetings`)
    expect(work).toHaveTextContent('Meeting notes\\Work')
    expect(within(work).queryByRole('button', { name: /^Make Work the default/ })).not.toBeInTheDocument()
    expect(row(spaces, 'Personal')).not.toHaveTextContent('Default')
  })

  it('adds a space and refuses a name that is taken', async () => {
    const { user, db } = renderSettings()
    const spaces = await section()
    const name = within(spaces).getByLabelText('New space name')
    await user.type(name, 'Side project{Enter}')
    await waitFor(() => expect(row(spaces, 'Side project')).toHaveTextContent('0 meetings'))
    expect(name).toHaveValue('')
    expect(db.spaces.map((s) => s.key)).toEqual(['work', 'personal', 'side-project'])

    await user.type(name, 'work')
    await user.click(within(spaces).getByRole('button', { name: 'Add space' }))
    expect(await within(spaces).findByRole('alert')).toHaveTextContent(/a space with that name exists already/i)
    await user.type(name, 's')
    expect(within(spaces).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('renames a space and keeps its meetings', async () => {
    const { user, db } = renderSettings()
    const spaces = await section()
    await waitFor(() => row(spaces, 'Personal'))
    await user.click(within(spaces).getByRole('button', { name: 'Rename the space Personal' }))
    const dialog = screen.getByRole('dialog', { name: 'Rename the space “Personal”' })
    const name = within(dialog).getByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Home{Enter}')
    await waitFor(() => expect(row(spaces, 'Home')).toHaveTextContent('Meeting notes\\Home'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(db.spaces.find((s) => s.key === 'personal')?.name).toBe('Home')
    await waitFor(() => expect(within(spaces).getByRole('button', { name: 'Rename the space Home' })).toHaveFocus())
    await within(spaces).findByText('Saved')
  })

  it('makes another space the default', async () => {
    const { user, db } = renderSettings()
    const spaces = await section()
    await waitFor(() => row(spaces, 'Personal'))
    await user.click(within(spaces).getByRole('button', { name: 'Make Personal the default space' }))
    await waitFor(() => expect(row(spaces, 'Personal')).toHaveTextContent('Default'))
    expect(row(spaces, 'Work')).not.toHaveTextContent('Default')
    expect(db.settings.default_space).toBe('personal')
    expect(within(spaces).getByRole('button', { name: 'Rename the space Personal' })).toHaveFocus()
  })

  it('gives a space its own export folder, and takes it away again', async () => {
    const { user, db } = renderSettings()
    const spaces = await section()
    await waitFor(() => row(spaces, 'Work'))
    await user.click(within(spaces).getByRole('button', { name: 'Export folder of the space Work' }))
    const folder = within(screen.getByRole('dialog')).getByLabelText("Folder for this space's Markdown files")
    await user.type(folder, 'relative')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toBeInTheDocument()
    await user.clear(folder)
    await user.type(folder, 'D:\\Work notes{Enter}')
    await waitFor(() => expect(row(spaces, 'Work')).toHaveTextContent('Exports to D:\\Work notes'))
    expect(db.spaces[0]?.export_dir).toBe('D:\\Work notes')

    await user.click(within(spaces).getByRole('button', { name: 'Export folder of the space Work' }))
    await user.clear(within(screen.getByRole('dialog')).getByLabelText("Folder for this space's Markdown files"))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(row(spaces, 'Work')).toHaveTextContent('Meeting notes\\Work'))
  })

  it('removes a space after asking where its meetings move', async () => {
    const { user, db } = renderSettings()
    const spaces = await section()
    await waitFor(() => row(spaces, 'Personal'))
    const total = db.meetings.length
    const moved = db.meetings.filter((m) => m.space === 'personal').length
    await user.click(within(spaces).getByRole('button', { name: 'Remove the space Personal' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove the space “Personal”?' })
    expect(dialog).toHaveTextContent(`Its ${moved} meetings and 1 linked repo are kept.`)
    expect(within(dialog).getByLabelText('Move them to')).toHaveValue('work')
    await user.click(within(dialog).getByRole('button', { name: 'Move and remove' }))
    await waitFor(() => expect(within(spaces).queryByText('Personal', { selector: 'p' })).not.toBeInTheDocument())
    expect(db.meetings.filter((m) => m.space === 'work')).toHaveLength(total)
    expect(row(spaces, 'Work')).toHaveTextContent(`${total} meetings, ${db.repos.length} linked repos`)
    expect(db.repos.every((r) => r.space === 'work')).toBe(true)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(within(spaces).getByRole('heading', { name: 'Spaces' })).toHaveFocus()
    expect(within(spaces).getByRole('status')).toHaveTextContent('Personal removed.')
    // The last space cannot be removed: there is nowhere for its meetings to go.
    expect(within(spaces).queryByRole('button', { name: /^Remove the space/ })).not.toBeInTheDocument()
  })

  it('removes an empty space without asking where to', async () => {
    const { user, db } = renderSettings()
    db.spaces.push({ key: 'side', name: 'Side', export_dir: '' })
    const spaces = await section()
    await waitFor(() => row(spaces, 'Side'))
    await user.click(within(spaces).getByRole('button', { name: 'Remove the space Side' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('It has no meetings and no linked repos.')
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(db.spaces.map((s) => s.key)).toEqual(['work', 'personal']))
  })
})
