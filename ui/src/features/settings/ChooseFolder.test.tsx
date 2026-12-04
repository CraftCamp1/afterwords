import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChooseFolder } from './ChooseFolder'

const shell = vi.hoisted(() => ({ canPickFolder: vi.fn(() => true), pickFolder: vi.fn<(start: string | null) => Promise<string | null>>() }))
vi.mock('../../shell/shell', () => shell)

afterEach(() => {
  shell.canPickFolder.mockReturnValue(true)
  shell.pickFolder.mockReset()
})

describe('Choose folder', () => {
  it('is not offered outside the desktop window', () => {
    shell.canPickFolder.mockReturnValue(false)
    render(<ChooseFolder start="" onPick={() => undefined} />)
    expect(screen.queryByRole('button', { name: 'Choose folder' })).not.toBeInTheDocument()
  })

  it('opens the dialog at the folder in the field and passes on the one picked', async () => {
    shell.pickFolder.mockResolvedValue('D:/Backups')
    const onPick = vi.fn()
    render(<ChooseFolder start=" C:/Old " onPick={onPick} />)
    await userEvent.click(screen.getByRole('button', { name: 'Choose folder' }))
    expect(shell.pickFolder).toHaveBeenCalledWith('C:/Old')
    await waitFor(() => expect(onPick).toHaveBeenCalledWith('D:/Backups'))
  })

  it('changes nothing when the dialog is cancelled or fails', async () => {
    const onPick = vi.fn()
    render(<ChooseFolder start="" onPick={onPick} />)
    shell.pickFolder.mockResolvedValueOnce(null)
    await userEvent.click(screen.getByRole('button', { name: 'Choose folder' }))
    expect(shell.pickFolder).toHaveBeenCalledWith(null)
    shell.pickFolder.mockRejectedValueOnce(new Error('no dialog'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Choose folder' })).not.toHaveAttribute('aria-disabled'))
    await userEvent.click(screen.getByRole('button', { name: 'Choose folder' }))
    await waitFor(() => expect(shell.pickFolder).toHaveBeenCalledTimes(2))
    expect(onPick).not.toHaveBeenCalled()
  })
})
