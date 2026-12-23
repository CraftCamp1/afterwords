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

type Db = ReturnType<typeof createMockServer>['db']

function renderApp(hash: string, prepare?: (db: Db) => void, scenario: Scenario = 'default') {
  const { server, db } = createMockServer(scenario)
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
  return userEvent.setup()
}

const summary = () => screen.findByRole('region', { name: 'Summary' })

describe('usage and cost in settings', () => {
  it('shows the total and the details of the chosen period', async () => {
    const user = renderApp('#/settings/usage')
    const section = await screen.findByRole('region', { name: 'Usage and cost' })
    const period = within(section).getByRole('combobox', { name: 'Period' })
    expect(period).toHaveDisplayValue('This month')
    const total = await within(section).findByText(/^About \$\d+\.\d\d$/, { selector: '[role=status] *' })
    const thisMonth = total.parentElement?.textContent
    expect(thisMonth).toMatch(/^About \$\d+\.\d\d[\d,]+ tokens$/)
    const models = await within(section).findByRole('table', { name: 'By model' })
    expect(within(models).getByRole('row', { name: /^example-large/ })).toHaveTextContent('Price not known')
    expect(within(models).getByRole('row', { name: /^qwen3/ })).toHaveTextContent('No charge')
    expect(within(section).getByText('1 request has no known price and is not in the amount.')).toBeVisible()

    await user.selectOptions(period, 'Last month')
    await waitFor(() => expect(within(section).queryByRole('row', { name: /^example-large/ })).toBeNull())
    const purposes = await within(section).findByRole('table', { name: 'By what it was for' })
    expect(within(purposes).getByRole('row', { name: /^Questions/ })).toHaveTextContent('4')
    expect(within(section).getByText(/tokens$/, { selector: '[role=status] *' }).parentElement?.textContent).not.toBe(thisMonth)
  })

  it('says so when nothing is counted yet', async () => {
    renderApp('#/settings/usage', (db) => (db.usage = []))
    expect(await screen.findByText(/^Nothing is counted yet/)).toBeVisible()
  })
})

describe('the cost on a summary', () => {
  it('opens to the tokens, the model and the meeting in all, and leads to all usage', async () => {
    const user = renderApp('#/meetings/1')
    const button = await within(await summary()).findByRole('button', { name: /^About \$\d+\.\d\d, cost of this summary$/ })
    await user.click(button)
    const panel = screen.getByRole('dialog', { name: 'Cost' })
    expect(panel).toHaveTextContent(/Tokens sent[\d,]+Tokens written[\d,]+Modelclaude-sonnetThis meeting in allAbout \$/)
    expect(panel).toHaveTextContent('An estimate from the service’s public prices')
    await user.keyboard('{Escape}')
    expect(button).toHaveFocus()
    await user.click(button)
    await user.click(screen.getByRole('button', { name: 'See all usage' }))
    expect(await screen.findByRole('region', { name: 'Usage and cost' })).toBeVisible()
  })

  it('shows the cost of the meeting on a version that was not counted', async () => {
    renderApp('#/meetings/1', (db) => {
      for (const use of db.usage) use.summaryId = null
    })
    expect(await within(await summary()).findByRole('button', { name: /cost of this meeting$/ })).toBeVisible()
  })

  it('is left out when nothing was counted', async () => {
    renderApp('#/meetings/1', (db) => (db.usage = []))
    const section = await summary()
    await within(section).findByRole('button', { name: 'Edit the summary' })
    expect(within(section).queryByRole('button', { name: /cost of/ })).toBeNull()
  })
})
