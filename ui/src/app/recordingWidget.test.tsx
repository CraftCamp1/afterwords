import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetClient } from '../api/client'
import { RecordingWidget } from '../features/recording/RecordingWidget'
import { createMockServer } from '../mocks/node'
import type { Scenario } from '../mocks/data'
import { Providers } from './Providers'
import { createQueryClient } from './queryClient'

const shell = vi.hoisted(() => ({ open: vi.fn(() => Promise.resolve(undefined)) }))
vi.mock('../shell/shell', async (original) => ({ ...(await original<object>()), openMainWindow: shell.open }))

let stop: (() => void) | null = null

afterEach(() => {
  stop?.()
  stop = null
  shell.open.mockClear()
})

function renderWidget(scenario: Scenario) {
  const { server, db } = createMockServer(scenario)
  server.listen({ onUnhandledFrame: 'error' })
  resetClient()
  const client = createQueryClient()
  const view = render(
    <Providers client={client}>
      <RecordingWidget />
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

describe('the recording widget', () => {
  it('shows the time, and pauses and resumes', async () => {
    const { db, user } = renderWidget('recording')
    expect(await screen.findByLabelText(/^Elapsed \d+:\d\d/, undefined, WAIT)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Pause recording' }))
    expect(await screen.findByLabelText(/^Paused at \d+:\d\d/, undefined, WAIT)).toBeInTheDocument()
    expect(db.recording?.state).toBe('paused')

    await user.click(screen.getByRole('button', { name: 'Resume recording' }))
    expect(await screen.findByRole('button', { name: 'Pause recording' }, WAIT)).toBeEnabled()
    expect(db.recording?.state).toBe('recording')
  })

  it('says when the recording is not being saved, and can still stop it', async () => {
    const { db } = renderWidget('recording')
    await screen.findByLabelText(/^Elapsed/, undefined, WAIT)
    if (!db.recording) throw new Error('not recording')
    db.recording.saveProblem = 'disk_full'
    expect(await screen.findByRole('alert', undefined, WAIT)).toHaveTextContent('Not saving: disk full')
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled()
  })

  it('stops the recording', async () => {
    const { db, user } = renderWidget('recording')
    await screen.findByLabelText(/^Elapsed/, undefined, WAIT)
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    await vi.waitFor(() => expect(db.recording).toBeNull(), WAIT)
    expect(await screen.findByRole('button', { name: 'Stop' }, WAIT)).toBeDisabled()
  })

  it('works the same when the PC loses its network', async () => {
    const { db, user } = renderWidget('recording')
    await screen.findByLabelText(/^Elapsed/, undefined, WAIT)
    fireEvent(window, new Event('offline'))
    try {
      await user.click(screen.getByRole('button', { name: 'Pause recording' }))
      expect(await screen.findByLabelText(/^Paused at \d+:\d\d/, undefined, WAIT)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Stop' }))
      await vi.waitFor(() => expect(db.recording).toBeNull(), WAIT)
    } finally {
      // The query library keeps this for the whole page.
      fireEvent(window, new Event('online'))
    }
  })

  it('brings the main window forward', async () => {
    const { user } = renderWidget('recording')
    await user.click(screen.getByRole('button', { name: 'Open AfterWords' }))
    expect(shell.open).toHaveBeenCalledOnce()
  })
})
