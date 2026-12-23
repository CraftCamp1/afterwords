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

const ASK = 'Ask the support team which exports customers use most'
const person = (task: string) => screen.findByRole('combobox', { name: `Person for: ${task}` })

describe('speaker names', () => {
  it('shows a name given to a speaker on the action items at once, also when two are made one', async () => {
    const { user } = renderApp('#/meetings/1')
    await user.click(await screen.findByRole('tab', { name: /^Action items/ }))
    expect(await person(ASK)).toHaveValue('Speaker 1')

    await user.click(screen.getByRole('button', { name: /^Participants: / }))
    const dialog = screen.getByRole('dialog', { name: 'Participants' })
    const name = async (label: string, value: string) => {
      const field = within(dialog).getByRole('textbox', { name: `Name of ${label}` })
      await user.clear(field)
      await user.type(field, `${value}{Enter}`)
    }
    await name('Speaker 1', 'Kari')
    await waitFor(async () => expect(await person(ASK)).toHaveValue('Kari'))
    await name('Speaker 2', 'Kari')
    await waitFor(async () => expect(await person('Update the release page with the new scope')).toHaveValue('Kari'))
    expect(within(dialog).queryByText(/no longer in the list/)).not.toBeInTheDocument()
  })

  it('saves a name typed under Participants when the list is closed by a click outside it', async () => {
    const { user, db } = renderApp('#/meetings/1')
    const speaker = () => db.meetings.find((m) => m.id === 1)?.speakers.find((s) => s.label === 'Speaker 1')
    await user.click(await screen.findByRole('button', { name: /^Participants: / }))
    const field = within(screen.getByRole('dialog', { name: 'Participants' })).getByRole('textbox', { name: 'Name of Speaker 1' })
    await user.clear(field)
    await user.type(field, 'Kari')
    await user.click(screen.getByRole('tab', { name: /^Decisions/ }))
    expect(screen.queryByRole('dialog', { name: 'Participants' })).not.toBeInTheDocument()
    await waitFor(() => expect(speaker()?.display_name).toBe('Kari'))
    expect(await screen.findByRole('button', { name: /^Participants: .*Kari/ })).toBeInTheDocument()
  })

  it('lists everyone in the meeting for an item, whoever has it now', async () => {
    const { user, db } = renderApp('#/meetings/1', (d) => {
      const speakers = d.meetings.find((m) => m.id === 1)?.speakers ?? []
      for (const s of speakers) s.display_name = { me: 'Mia', 'Speaker 1': 'Kari', 'Speaker 2': 'Ola' }[s.label] ?? null
    })
    await user.click(await screen.findByRole('tab', { name: /^Action items/ }))
    const field = await person(ASK)
    await waitFor(() => expect(field).toHaveValue('Kari'))
    await user.click(field)
    const options = () => screen.getAllByRole('option').map((o) => o.textContent)
    expect(options()).toEqual(['Mia', 'Kari', 'Ola'])
    // Typing narrows the list, and Escape puts the name back.
    await user.clear(field)
    await user.type(field, 'ol')
    expect(options()).toEqual(['Ola'])
    await user.keyboard('{Escape}')
    expect(field).toHaveValue('Kari')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()

    await user.keyboard('{ArrowUp}{Enter}')
    await waitFor(() => expect(db.actionItems.find((i) => i.task === ASK)?.owner).toBe('Ola'))
    await user.click(field)
    await user.click(screen.getByRole('option', { name: 'Mia' }))
    await waitFor(() => expect(db.actionItems.find((i) => i.task === ASK)?.owner).toBe('Mia'))
  })

  it('asks who a label was that is no longer in the meeting, and the answer can be changed', async () => {
    const { user } = renderApp('#/meetings/1', (d) => {
      const meeting = d.meetings.find((m) => m.id === 1)
      const item = d.actionItems.find((i) => i.task === ASK)
      if (item) item.owner = 'Speaker 9'
      for (const s of meeting?.speakers ?? []) if (s.label === 'Speaker 1') s.display_name = 'Kari'
    })
    await user.click(await screen.findByRole('tab', { name: /^Action items/ }))
    expect(await person(ASK)).toHaveValue('Speaker 9')
    await user.click(screen.getByRole('button', { name: /^Participants: / }))
    const who = screen.getByRole('combobox', { name: 'Who was Speaker 9?' })
    await user.selectOptions(who, 'Kari')
    await waitFor(async () => expect(await person(ASK)).toHaveValue('Kari'))
    await waitFor(() => expect(who).toBeEnabled())
    await user.selectOptions(who, 'Speaker 2')
    await waitFor(async () => expect(await person(ASK)).toHaveValue('Speaker 2'))
  })
})

describe('the Code tab', () => {
  it('is off until it is turned on under Advanced in the settings', async () => {
    const { user, db } = renderApp('#/settings/code')
    const advanced = await screen.findByRole('group', { name: 'Advanced' })
    expect(within(advanced).getByRole('button', { name: 'Code' })).toBeInTheDocument()
    const show = await screen.findByRole('checkbox', { name: 'Show the Code tab on meetings' })
    expect(show).not.toBeChecked()
    expect(db.repos.length).toBeGreaterThan(0)
    window.location.hash = '#/meetings/1'
    expect(await screen.findByRole('tab', { name: /^Decisions/ })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Code' })).not.toBeInTheDocument()

    window.location.hash = '#/settings/code'
    await user.click(await screen.findByRole('checkbox', { name: 'Show the Code tab on meetings' }))
    await waitFor(() => expect(db.settings.code_tab).toBe(true))
    window.location.hash = '#/meetings/1'
    expect(await screen.findByRole('tab', { name: 'Code' })).toBeInTheDocument()
  })
})
