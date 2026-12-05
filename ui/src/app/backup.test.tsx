import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetClient } from '../api/client'
import type { Scenario } from '../mocks/data'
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

function renderSettings(scenario: Scenario, prepare?: (db: ReturnType<typeof createMockServer>['db']) => void) {
  const { server, db } = createMockServer(scenario)
  db.backup.runMs = 600
  prepare?.(db)
  server.listen({ onUnhandledFrame: 'error' })
  resetClient()
  window.location.hash = '#/settings/backup'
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
  return { db, client, user: userEvent.setup() }
}

const WAIT = { timeout: 4000 }

const section = () => screen.findByRole('region', { name: 'Backup' })
const backUpNow = (s: HTMLElement) => within(s).getByRole('button', { name: /^(Back up now|Backing up…)$/ })

describe('backup in settings', () => {
  it('says when nothing was backed up yet and why the button waits', async () => {
    renderSettings('nobackup')
    const s = await section()
    expect(await within(s).findByText('Never backed up.')).toBeInTheDocument()
    expect(within(s).getByText('Choose a folder for backups first.')).toBeInTheDocument()
    expect(backUpNow(s)).toHaveAttribute('aria-disabled', 'true')
    expect(within(s).getByText(/Before each upgrade the database is also copied to/)).toHaveTextContent(
      'C:\\Users\\you\\AppData\\Local\\MeetingNotes\\backups',
    )
  })

  it('shows the last backup with its folder and size', async () => {
    renderSettings('default')
    const s = await section()
    expect(await within(s).findByText(/MeetingNotes backup /)).toHaveTextContent(/^D:\\Backups\\MeetingNotes backup/)
    expect(within(s).getByText(/1\.7 GB in 214 files\./)).toBeInTheDocument()
    expect(within(s).getByRole('textbox', { name: 'Backup folder' })).toHaveValue('D:\\Backups')
  })

  it('refuses a relative folder and one inside the data folder in plain words', async () => {
    const { db, user } = renderSettings('nobackup')
    const s = await section()
    const field = await within(s).findByRole('textbox', { name: 'Backup folder' })

    await user.type(field, 'Backups')
    await user.tab()
    expect(await within(s).findByRole('alert')).toHaveTextContent("Write the folder's full path, such as D:\\Backups.")

    await user.clear(field)
    await user.type(field, 'C:\\Users\\you\\AppData\\Local\\MeetingNotes\\copies')
    await user.tab()
    expect(await within(s).findByRole('alert')).toHaveTextContent("inside the app's own data folder")
    expect(db.backup.folder).toBe('')
  })

  it('keeps a chosen folder and says when its drive is not there', async () => {
    const { db, user } = renderSettings('nobackup')
    const s = await section()
    const field = await within(s).findByRole('textbox', { name: 'Backup folder' })
    await user.type(field, '"E:\\unplugged"')
    await user.tab()
    expect(await within(s).findByText(/does not exist\. Connect its drive/)).toBeInTheDocument()
    expect(field).toHaveValue('E:\\unplugged')
    expect(db.backup.folder).toBe('E:\\unplugged')
    expect(backUpNow(s)).toHaveAttribute('aria-disabled', 'true')
  })

  it('follows a folder changed elsewhere while the field is not being edited', async () => {
    const { db, client } = renderSettings('default')
    const s = await section()
    const field = await within(s).findByRole('textbox', { name: 'Backup folder' })
    db.backup.folder = 'E:\\Elsewhere'
    await client.invalidateQueries()
    await waitFor(() => expect(field).toHaveValue('E:\\Elsewhere'))
  })

  it('keeps the folder when the field is emptied, and removes it only when asked', async () => {
    const { db, user } = renderSettings('default')
    const s = await section()
    const field = await within(s).findByRole('textbox', { name: 'Backup folder' })
    await user.clear(field)
    await user.tab()
    expect(field).toHaveValue('D:\\Backups')
    expect(db.backup.folder).toBe('D:\\Backups')

    await user.click(within(s).getByRole('button', { name: 'Remove folder' }))
    await waitFor(() => expect(field).toHaveValue(''))
    expect(db.backup.folder).toBe('')
    expect(within(s).getByRole('status')).toHaveTextContent('Backup folder removed.')
    expect(within(s).getByRole('heading', { name: 'Backup' })).toHaveFocus()
    expect(within(s).queryByRole('button', { name: 'Remove folder' })).not.toBeInTheDocument()
  })

  it('backs up with live progress, announces only the start and the end, and keeps focus', async () => {
    const { db, user } = renderSettings('nobackup', (d) => {
      d.backup.folder = 'D:\\Backups'
      d.backup.runMs = 2500
    })
    const s = await section()
    const button = await within(s).findByRole('button', { name: 'Back up now' })
    const status = within(s).getByRole('status')
    await user.click(button)

    expect(await within(s).findByRole('progressbar', { name: 'Backup progress' })).toBeInTheDocument()
    expect(status).toHaveTextContent('Backup started.')
    expect(backUpNow(s)).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() => expect(within(s).getByText(/ of /)).toBeInTheDocument(), WAIT)
    expect(status).toHaveTextContent('Backup started.')

    await waitFor(() => expect(status).toHaveTextContent(/^Backup finished: /), WAIT)
    expect(within(s).queryByRole('progressbar')).not.toBeInTheDocument()
    expect(within(s).queryByText('Never backed up.')).not.toBeInTheDocument()
    expect(backUpNow(s)).toHaveFocus()
    expect(backUpNow(s)).not.toHaveAttribute('aria-disabled', 'true')
    expect(db.backup.last).not.toBeNull()
  })

  it('says why a run failed, and keeps the last good backup in view', async () => {
    const { user } = renderSettings('default', (d) => {
      d.backup.failNext = 'The backup stopped: the disk is full. Nothing was kept from this run.'
    })
    const s = await section()
    await user.click(await within(s).findByRole('button', { name: 'Back up now' }))
    const status = within(s).getByRole('status')
    await waitFor(() => expect(status).toHaveTextContent(/^The backup failed\. The backup stopped: the disk is full/), WAIT)
    expect(within(s).getByText(/^The last backup failed\./)).toBeInTheDocument()
    expect(within(s).getByText(/1\.7 GB in 214 files\./)).toBeInTheDocument()
  })

  it('shows a run that is already going when the page opens', async () => {
    renderSettings('backuprunning', (d) => {
      d.backup.runMs = 10 * 60_000
    })
    const s = await section()
    expect(await within(s).findByRole('progressbar', { name: 'Backup progress' })).toBeInTheDocument()
    expect(within(s).getByRole('button', { name: 'Backing up…' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(s).getByRole('status')).toBeEmptyDOMElement()
  })
})
