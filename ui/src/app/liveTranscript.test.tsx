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

const WAIT = { timeout: 5000 }

async function record(prepare?: (db: ReturnType<typeof createMockServer>['db']) => void) {
  const { server, db } = createMockServer('default')
  prepare?.(db)
  server.listen({ onUnhandledFrame: 'error' })
  resetClient()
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
  const user = userEvent.setup()
  const [button] = await screen.findAllByRole('button', { name: 'New recording' }, WAIT)
  if (!button) throw new Error('no button')
  await user.click(button)
  await waitFor(() => expect(db.recording).not.toBeNull(), WAIT)
  const drawer = await screen.findByRole('complementary', { name: 'Transcript' }, WAIT)
  return { db, user, drawer }
}

describe('the transcript while recording', () => {
  it('says that lines are coming, shows them as they come, and that the rest follows after Stop', async () => {
    const { db, drawer } = await record()
    expect(await within(drawer).findByText(/^The transcript appears here while you record/, undefined, WAIT)).toBeInTheDocument()
    if (!db.recording) throw new Error('not recording')
    db.recording.startedAt -= 10_000
    expect(await within(drawer).findByText(/to servere som er nesten fulle/, undefined, WAIT)).toBeInTheDocument()
    expect(within(drawer).getByText(/^Live, about half a minute behind/)).toBeInTheDocument()
    expect(within(drawer).queryByText(/servere/)?.closest('li')).toHaveTextContent('others')
  })

  it('says when the PC did not keep up, and keeps what was written', async () => {
    const { db, drawer } = await record()
    if (!db.recording) throw new Error('not recording')
    db.recording.startedAt -= 6000
    await within(drawer).findByText(/Vi tar kapasiteten først/, undefined, WAIT)
    db.recording.liveEnded = true
    expect(await within(drawer).findByText(/^This PC could not keep up/, undefined, WAIT)).toBeInTheDocument()
    expect(within(drawer).getByText(/Vi tar kapasiteten først/)).toBeInTheDocument()
  })

  it('waits until the recording ends when it is turned off', async () => {
    const { drawer } = await record((db) => {
      db.settings.live_transcript = false
    })
    expect(await within(drawer).findByText('The transcript is written after you stop recording.', undefined, WAIT)).toBeInTheDocument()
  })
})
