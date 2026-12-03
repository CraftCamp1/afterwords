import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resetClient } from '../api/client'
import { SPEECH_DOWNLOAD_MS, type Scenario } from '../mocks/data'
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

function renderApp(scenario: Scenario, hash = '#/') {
  const { server, db } = createMockServer(scenario)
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
const NOTE = 'The first transcription downloads the speech model once (about 828 MB, from Hugging Face). The audio stays on this PC.'

describe('the speech model download', () => {
  it('shows the download with its bytes, then transcription from 0', async () => {
    const { db } = renderApp('newpc', '#/meetings/2')
    expect(
      await screen.findByText(/^Downloading the speech model \(one time\), step 1 of 5, \d+ of 828 MB$/, undefined, WAIT),
    ).toBeInTheDocument()
    const list = await screen.findByRole('region', { name: 'All meetings' })
    const item = within(list).getByText('Downloading the speech model').closest('button')
    expect(item && within(item).getByRole('progressbar')).toBeInTheDocument()

    const job = db.jobs.find((j) => j.meeting_id === 2 && j.state === 'running')
    if (!job) throw new Error('job not found')
    db.jobStarted.set(job.id, Date.now() - SPEECH_DOWNLOAD_MS)
    expect(await screen.findByText(/^Transcribing, step 1 of 5, \d+% done$/, undefined, WAIT)).toBeInTheDocument()
    expect(db.speechModelPresent).toBe(true)
    expect(screen.queryByText(/Downloading the speech model/)).not.toBeInTheDocument()
  })

  it('says before the first recording that the model is downloaded once, and not once it is here', async () => {
    const { user } = renderApp('newpc')
    await user.click(await screen.findByRole('button', { name: 'New recording' }))
    expect(await within(screen.getByRole('dialog', { name: 'New recording' })).findByText(NOTE)).toBeInTheDocument()
    stop?.()

    const next = renderApp('default')
    await next.user.click(await screen.findByRole('button', { name: 'New recording' }))
    const dialog = screen.getByRole('dialog', { name: 'New recording' })
    await within(dialog).findByText('Tell the other participants that the meeting is recorded.')
    expect(within(dialog).queryByText(/speech model/)).not.toBeInTheDocument()
  })

  it('says it in the first-run setup of a new install', async () => {
    renderApp('firstrun')
    await screen.findByRole('heading', { name: 'Choose a summary engine' })
    expect(screen.getByText(NOTE)).toBeInTheDocument()
  })
})
