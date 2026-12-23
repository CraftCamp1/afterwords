import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Mock } from 'vitest'
import type { ServiceStatus } from './shell'
import { ShellGate } from './ShellGate'

interface ShellMock {
  status: ServiceStatus
  push: ((status: ServiceStatus) => void) | null
  busy: ((message: string | null) => void) | null
  restoring: boolean
  reload: Mock<() => void>
  restart: Mock<() => Promise<undefined>>
}

const shell: ShellMock = vi.hoisted(() => ({
  status: { state: 'starting' },
  push: null,
  busy: null,
  restoring: false,
  reload: vi.fn(),
  restart: vi.fn(() => Promise.resolve(undefined)),
}))

vi.mock('./shell', () => ({
  getServiceStatus: () => Promise.resolve(shell.status),
  restartService: shell.restart,
  reloadPage: shell.reload,
  isRestoring: () => shell.restoring,
  onServiceStatus: (handler: (status: ServiceStatus) => void) => {
    shell.push = handler
    return Promise.resolve(() => undefined)
  },
  answerFlushRequests: () => Promise.resolve(() => undefined),
  onShellBusy: (handler: (message: string | null) => void) => {
    shell.busy = handler
    return Promise.resolve(() => undefined)
  },
}))

function renderGate(status: ServiceStatus) {
  shell.status = status
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ShellGate>
        <p>the app</p>
      </ShellGate>
    </QueryClientProvider>,
  )
}

describe('ShellGate', () => {
  afterEach(() => shell.restart.mockClear())

  it('shows the app once the service runs', async () => {
    renderGate({ state: 'running' })
    expect(await screen.findByText('the app')).toBeInTheDocument()
  })

  it('shows the logo while the service starts for the first time', async () => {
    renderGate({ state: 'starting' })
    expect(await screen.findByRole('status')).toHaveTextContent('Starting AfterWords')
    expect(screen.queryByText('the app')).not.toBeInTheDocument()
  })

  it('shows what failed and restarts on Retry, never a blank window', async () => {
    renderGate({ state: 'failed', message: 'Could not run `uv`', logDir: 'logs' })
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not run `uv`')
    expect(screen.queryByText('the app')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(shell.restart).toHaveBeenCalledOnce()
  })

  it('keeps the app mounted behind the screen when the service stops later', async () => {
    renderGate({ state: 'running' })
    await screen.findByText('the app')
    act(() => shell.push?.({ state: 'failed', message: 'exit code 1', logDir: '' }))
    expect(await screen.findByText('The service stopped')).toBeInTheDocument()
    expect(screen.getByText('the app')).toBeInTheDocument()
  })

  it('shows a wait screen while the shell is quitting', async () => {
    renderGate({ state: 'running' })
    await screen.findByText('the app')
    act(() => shell.busy?.('Closing AfterWords…'))
    expect(await screen.findByRole('status')).toHaveTextContent(/^Closing AfterWords…$/)
    act(() => shell.busy?.(null))
    expect(screen.queryByText('Closing AfterWords…')).not.toBeInTheDocument()
  })

  it('says so while the service starts again', async () => {
    renderGate({ state: 'running' })
    await screen.findByText('the app')
    act(() => shell.push?.({ state: 'starting' }))
    expect(await screen.findByRole('status')).toHaveTextContent(/^Starting the service again$/)
  })

  it('loads the page anew after a restore, and not after any other restart', async () => {
    try {
      renderGate({ state: 'running' })
      await screen.findByText('the app')
      act(() => shell.push?.({ state: 'starting' }))
      act(() => shell.push?.({ state: 'running' }))
      expect(shell.reload).not.toHaveBeenCalled()
      shell.restoring = true
      act(() => shell.push?.({ state: 'starting' }))
      act(() => shell.push?.({ state: 'running' }))
      expect(shell.reload).toHaveBeenCalledOnce()
    } finally {
      shell.restoring = false
    }
  })
})
