import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { TabPanel, Tabs } from './Tabs'

const TABS = [
  { key: 'a', label: 'Summary' },
  { key: 'b', label: 'Transcript' },
  { key: 'c', label: 'My notes' },
] as const

function Harness() {
  const [tab, setTab] = useState<'a' | 'b' | 'c'>('a')
  return (
    <>
      <Tabs id="t" label="Content" tabs={TABS} value={tab} onChange={setTab} />
      <TabPanel id="t" tab={tab}>
        panel {tab}
      </TabPanel>
    </>
  )
}

describe('Tabs', () => {
  it('links tabs and panel for assistive technology', () => {
    render(<Harness />)
    const tab = screen.getByRole('tab', { name: 'Summary' })
    expect(tab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel', { name: 'Summary' })).toHaveTextContent('panel a')
  })

  it('moves with the arrow keys, Home and End, and wraps around', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('tab', { name: 'Summary' }))
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Transcript' })).toHaveFocus()
    expect(screen.getByRole('tabpanel')).toHaveTextContent('panel b')
    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { name: 'My notes' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Summary' })).toHaveFocus()
    await user.keyboard('{ArrowLeft}{Home}')
    expect(screen.getByRole('tabpanel')).toHaveTextContent('panel a')
  })

  it('keeps only the selected tab in the tab order', () => {
    render(<Harness />)
    expect(screen.getByRole('tab', { name: 'Transcript' })).toHaveAttribute('tabindex', '-1')
  })
})
