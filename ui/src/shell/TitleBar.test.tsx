import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TitleBar } from './TitleBar'

const win = vi.hoisted(() => ({
  minimize: vi.fn(() => Promise.resolve()),
  toggleMaximize: vi.fn(() => Promise.resolve()),
  close: vi.fn(() => Promise.resolve()),
  isMaximized: vi.fn(() => Promise.resolve(true)),
  onResized: vi.fn(() => Promise.resolve(() => undefined)),
}))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => win }))

describe('the window top bar', () => {
  it('names the app and minimizes, restores and closes the window', async () => {
    const user = userEvent.setup()
    render(<TitleBar />)
    expect(screen.getByText('AfterWords')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Minimize' }))
    await user.click(await screen.findByRole('button', { name: 'Restore' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect([win.minimize, win.toggleMaximize, win.close].map((f) => f.mock.calls.length)).toEqual([1, 1, 1])
  })
})
