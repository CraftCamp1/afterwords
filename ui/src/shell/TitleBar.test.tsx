import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { publishBarToggle, readBarSlot } from '../features/sidebar/sidebarToggle'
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

  it('holds the side menu button beside the name, and none when the app gives none', async () => {
    const user = userEvent.setup()
    const toggle = vi.fn()
    render(<TitleBar />)
    expect(screen.queryByRole('button', { name: /side menu/ })).not.toBeInTheDocument()
    act(() => publishBarToggle({ shown: true, toggle }))
    await user.click(screen.getByRole('button', { name: 'Hide the side menu' }))
    expect(toggle).toHaveBeenCalledTimes(1)
    act(() => publishBarToggle({ shown: false, toggle }))
    expect(screen.getByRole('button', { name: 'Show the side menu' })).toHaveAttribute('aria-expanded', 'false')
    act(() => publishBarToggle(null))
    expect(screen.queryByRole('button', { name: /side menu/ })).not.toBeInTheDocument()
  })

  it('gives the app a place after the menu button, for as long as the bar is there', () => {
    const { unmount } = render(<TitleBar />)
    expect(screen.getByRole('banner')).toContainElement(readBarSlot())
    unmount()
    expect(readBarSlot()).toBeNull()
  })
})
