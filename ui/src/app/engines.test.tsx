import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { QueryClient } from '@tanstack/react-query'
import { http, HttpResponse } from 'msw'
import { resetClient } from '../api/client'
import { MOCK_CONNECTION } from '../api/connection'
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

const url = (path: string) => `${MOCK_CONNECTION.baseUrl}${path}`

type Handlers = Parameters<ReturnType<typeof createMockServer>['server']['use']>

function renderApp(scenario: Scenario, hash: string, ...overrides: Handlers) {
  const { server, db } = createMockServer(scenario)
  server.listen({ onUnhandledFrame: 'error' })
  server.use(...overrides)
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
  return { db, client, user: userEvent.setup() }
}

const WAIT = { timeout: 4000 }
const FAKE_KEY = 'fake-test-key-0000'

const card = (name: string | RegExp) => screen.findByRole('region', { name }, WAIT)

/** Everything the query client keeps: query data, keys, and mutation variables. */
function cached(client: QueryClient): string {
  return JSON.stringify([
    client.getQueryCache().getAll().map((q) => [q.queryKey, q.state.data]),
    client.getMutationCache().getAll().map((m) => m.state.variables),
  ])
}

describe('engine menu', () => {
  it('shows an engine that is not ready as disabled, with what is missing, and links to Settings', async () => {
    const { user } = renderApp('default', '#/meetings/1')
    await user.click(await screen.findByRole('button', { name: 'Summary engine: Claude (Claude Code sign-in)' }, WAIT))
    const apiKey = screen.getByRole('menuitemradio', { name: /^Claude \(API key\)/ })
    expect(apiKey).toHaveAttribute('aria-disabled', 'true')
    expect(apiKey).toHaveTextContent('No Claude API key is set.')
    expect(screen.getByRole('menuitemradio', { name: /^llm\.example\.test/ })).toHaveTextContent('Sent to llm.example.test')
    await user.click(apiKey)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Set up engines in Settings' }))
    expect(window.location.hash).toBe('#/settings')
    expect(await screen.findByRole('heading', { name: 'Engines' })).toBeInTheDocument()
  })
})

describe('where the text goes', () => {
  it('names the host of a hosted general engine in the meeting', async () => {
    const { db } = renderApp('default', '#/meetings/1')
    const meeting = db.meetings.find((m) => m.id === 1)
    if (meeting) meeting.engine = 'openai'
    expect(await screen.findByText('Sent to llm.example.test', undefined, WAIT)).toBeInTheDocument()
  })

  it('says nothing leaves the PC for the general engine pointed at this PC', async () => {
    const { db, user } = renderApp('localgeneral', '#/meetings/1')
    const meeting = db.meetings.find((m) => m.id === 1)
    if (meeting) meeting.engine = 'openai'
    const trigger = await screen.findByRole('button', { name: 'Summary engine: 127.0.0.1' }, WAIT)
    expect(screen.queryByText(/^Sent to/)).not.toBeInTheDocument()
    await user.click(trigger)
    expect(screen.getByRole('menuitemradio', { name: /^127\.0\.0\.1/ })).toHaveTextContent('Stays on this PC')
  })

  it('says where the text goes for each engine in Settings', async () => {
    renderApp('default', '#/settings')
    expect(within(await card('llm.example.test')).getByText('Sent to llm.example.test')).toBeInTheDocument()
    expect(within(await card('Ollama on this PC')).getByText('Stays on this PC')).toBeInTheDocument()
    expect(within(await card('Ollama on this PC')).getByText('Ollama is not running at http://127.0.0.1:11434.')).toBeInTheDocument()
    expect(screen.getByText(/Keys are kept in Windows Credential Manager on this PC/)).toBeInTheDocument()
  })
})

describe('the key field', () => {
  it('is never prefilled, clears after saving and keeps the key out of the page and the caches', async () => {
    const { db, client, user } = renderApp('default', '#/settings')
    const section = await card('Claude (API key)')
    const input = within(section).getByLabelText('API key')
    expect(input).toHaveAttribute('type', 'password')
    expect(input).toHaveAttribute('autocomplete', 'off')
    expect(input).toHaveValue('')
    await user.type(input, FAKE_KEY)
    await user.click(within(section).getByRole('button', { name: 'Save key' }))
    expect(await within(section).findByText('A key is saved.')).toBeInTheDocument()
    expect(within(section).queryByLabelText('API key')).not.toBeInTheDocument()
    expect(within(section).getByRole('button', { name: 'Replace' })).toHaveFocus()
    expect(within(section).getByText('Key saved.')).toBeInTheDocument()
    expect(db.engines.claudeApi.keySet).toBe(true)
    expect(document.body.innerHTML).not.toContain(FAKE_KEY)
    expect(cached(client)).not.toContain(FAKE_KEY)
    expect(JSON.stringify(localStorage)).not.toContain(FAKE_KEY)
    expect(window.location.href).not.toContain(FAKE_KEY)

    await user.click(within(section).getByRole('button', { name: 'Replace' }))
    const again = within(section).getByLabelText('New API key')
    expect(again).toHaveValue('')
    expect(again).toHaveFocus()
  })

  it('removes the key only after the confirmation, and gives focus back on Cancel', async () => {
    const { db, user } = renderApp('default', '#/settings')
    const section = await card('llm.example.test')
    expect(within(section).getByText('A key is saved.')).toBeInTheDocument()
    const remove = within(section).getByRole('button', { name: 'Remove' })
    await user.click(remove)
    const confirm = screen.getByRole('dialog', { name: 'Remove the saved key?' })
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(remove).toHaveFocus()
    expect(db.engines.openai.keySet).toBe(true)

    await user.click(remove)
    await user.click(within(screen.getByRole('dialog', { name: 'Remove the saved key?' })).getByRole('button', { name: 'Remove' }))
    const input = await within(section).findByLabelText('API key')
    expect(input).toHaveFocus()
    expect(db.engines.openai.keySet).toBe(false)
    expect(within(section).getByText('No API key is set for llm.example.test.')).toBeInTheDocument()
  })

  it('shows why a key was refused, next to the field, without the key', async () => {
    const { user } = renderApp('default', '#/settings')
    const section = await card('Claude (API key)')
    const input = within(section).getByLabelText('API key')
    await user.type(input, 'short')
    await user.click(within(section).getByRole('button', { name: 'Save key' }))
    const error = await within(section).findByText('That does not look like an API key: 8 to 500 characters, no spaces.')
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(input.getAttribute('aria-describedby')).toContain(error.id)
  })
})

describe('Test', () => {
  it('says it is testing, then that it works with the time', async () => {
    const { db, user } = renderApp('default', '#/settings')
    db.engines.testDelayMs = 300
    const section = await card('llm.example.test')
    const test = within(section).getByRole('button', { name: 'Test' })
    await user.click(test)
    expect(within(section).getByRole('button', { name: 'Testing…' })).toHaveAttribute('aria-disabled', 'true')
    expect(within(section).getByText('Testing. This can take up to 30 seconds.')).toBeInTheDocument()
    expect(await within(section).findByText('Works (1.2 s).', undefined, WAIT)).toBeInTheDocument()
  })

  it('gives the reason when the test fails', async () => {
    const { db, user } = renderApp('default', '#/settings')
    db.engines.testDelayMs = 0
    db.engines.tests.openai = { ok: false, reason: 'The service refused the key (401).', elapsedMs: 420 }
    const section = await card('llm.example.test')
    await user.click(within(section).getByRole('button', { name: 'Test' }))
    const result = await within(section).findByText('Did not work: The service refused the key (401).')
    expect(result.closest('[aria-live]')).toHaveAttribute('aria-live', 'polite')
  })
})

describe('the general engine fields', () => {
  it('shows field errors from the service next to the field and saves a good value', async () => {
    const { db, user } = renderApp('default', '#/settings')
    const section = await card('llm.example.test')
    const address = within(section).getByLabelText('Address')
    await user.clear(address)
    await user.type(address, 'http://llm.example.test/v1')
    await user.tab()
    const error = await within(section).findByText(
      'The service address for llm.example.test must use https://; plain http is only allowed on this PC.',
    )
    expect(address).toHaveAttribute('aria-invalid', 'true')
    expect(address.getAttribute('aria-describedby')).toContain(error.id)
    expect(address).toHaveValue('http://llm.example.test/v1')
    expect(db.engines.openai.baseUrl).toBe('https://llm.example.test/v1')

    const context = within(section).getByLabelText('Context size (tokens)')
    await user.clear(context)
    await user.type(context, '100{Enter}')
    expect(await within(section).findByText('At least 4096 tokens.')).toBeInTheDocument()

    await user.clear(address)
    await user.type(address, 'https://llm2.example.test/v1')
    await user.tab()
    await waitFor(() => expect(db.engines.openai.baseUrl).toBe('https://llm2.example.test/v1'))
    expect(await screen.findByRole('region', { name: 'llm2.example.test' })).toBeInTheDocument()
    // The key belonged to the old address.
    expect(db.engines.openai.keySet).toBe(false)
  })

  it('makes a ready engine the default', async () => {
    const { db, user } = renderApp('default', '#/settings')
    const section = await card('llm.example.test')
    await user.click(within(section).getByRole('button', { name: 'Use llm.example.test as default' }))
    expect(await within(section).findByText('Default')).toBeInTheDocument()
    expect(db.settings.default_engine).toBe('openai')
    expect(within(await card('Claude (API key)')).getByRole('button', { name: 'Use Claude (API key) as default' })).toBeDisabled()
  })
})

describe('first-run setup', () => {
  it('lists the engines that need no other install first, and Ollama last as a separate install', async () => {
    renderApp('firstrun', '#/')
    const choices = await screen.findAllByRole('radio', undefined, WAIT)
    const names = ['Claude (Claude Code sign-in)', 'Claude (API key)', 'OpenAI-compatible service', 'Ollama on this PC']
    expect(choices).toHaveLength(names.length)
    names.forEach((name, i) => expect(choices[i]).toHaveAccessibleName(name))
    expect(choices.at(-1)).toHaveAccessibleDescription(/Needs a separate install/)
  })

  it('reminds a new user to tell participants and to check what the employer allows', async () => {
    renderApp('firstrun', '#/')
    await screen.findByRole('heading', { name: 'Choose a summary engine', level: 1 }, WAIT)
    expect(screen.getByText(/tell the other participants that the meeting is recorded/)).toBeVisible()
    expect(screen.getByText(/check what your employer allows/)).toBeVisible()
  })

  it('sets up a chosen engine and finishes', async () => {
    const { db, user } = renderApp('firstrun', '#/')
    const heading = await screen.findByRole('heading', { name: 'Choose a summary engine', level: 1 }, WAIT)
    await waitFor(() => expect(heading).toHaveFocus())
    expect(screen.queryByText(/Your meetings will appear here/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Claude (API key)' }))
    const finish = screen.getByRole('button', { name: 'Finish' })
    // Focusable while it cannot act, so the note saying why can be reached.
    expect(finish).toHaveAttribute('aria-disabled', 'true')
    expect(finish).toHaveAccessibleDescription('Finish is possible once Claude (API key) is ready.')
    await user.click(finish)
    expect(db.engines.setupDone).toBe(false)
    expect(screen.getByRole('heading', { name: 'Set up Claude (API key)' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('API key'), FAKE_KEY)
    await user.click(screen.getByRole('button', { name: 'Save key' }))
    await waitFor(() => expect(finish).not.toHaveAttribute('aria-disabled'))
    expect(document.body.innerHTML).not.toContain(FAKE_KEY)

    await user.click(finish)
    expect(await screen.findByText('Setup is done. Start a meeting with New recording.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Choose a summary engine' })).not.toBeInTheDocument()
    expect(db.engines.setupDone).toBe(true)
    expect(db.settings.default_engine).toBe('claude_api')
  })

  it('shows why the service would not finish', async () => {
    const { db, user } = renderApp('firstrun', '#/')
    await user.click(await screen.findByRole('radio', { name: 'Claude (API key)' }, WAIT))
    await user.type(screen.getByLabelText('API key'), FAKE_KEY)
    await user.click(screen.getByRole('button', { name: 'Save key' }))
    const finish = screen.getByRole('button', { name: 'Finish' })
    await waitFor(() => expect(finish).not.toHaveAttribute('aria-disabled'))
    db.engines.claudeApi.keySet = false
    await user.click(finish)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not finished: Claude (API key) is not ready: No Claude API key is set.',
    )
    expect(db.engines.setupDone).toBe(false)
  })

  it('can be put off for this run, and recording still works', async () => {
    const { db, user } = renderApp('firstrun', '#/')
    await user.click(await screen.findByRole('button', { name: 'Set up later' }, WAIT))
    expect(screen.queryByRole('heading', { name: 'Choose a summary engine' })).not.toBeInTheDocument()
    expect(screen.getByText('Summaries need an engine. Set one up in Settings when you are ready.')).toHaveFocus()
    expect(db.engines.setupDone).toBe(false)
    expect(localStorage).toHaveLength(0)
    const recorder = screen.getByRole('region', { name: /^Recorder/ })
    await user.click(await within(recorder).findByRole('button', { name: 'New recording' }))
    await user.click(within(screen.getByRole('dialog', { name: 'New recording' })).getByRole('button', { name: 'Start recording' }))
    await waitFor(() => expect(db.recording).not.toBeNull())
  })

  it('is not shown once setup is done', async () => {
    renderApp('empty', '#/')
    expect(await screen.findByText(/Your meetings will appear here/, undefined, WAIT)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Choose a summary engine' })).not.toBeInTheDocument()
  })
})

describe('first-run setup, more', () => {
  it('never shows the empty meetings page while the setup state loads', async () => {
    let flashed = false
    const watch = new MutationObserver(() => {
      if (document.body.textContent.includes('Your meetings will appear here')) flashed = true
    })
    watch.observe(document.body, { childList: true, subtree: true, characterData: true })
    renderApp('firstrun', '#/')
    await screen.findByRole('heading', { name: 'Choose a summary engine', level: 1 }, WAIT)
    watch.disconnect()
    expect(flashed).toBe(false)
  })

  it('starts on an engine this build includes and says plainly that the sign-in is left out', async () => {
    const { db, user } = renderApp('firstrun', '#/')
    db.engines.claudeIncluded = false
    expect(await screen.findByRole('radio', { name: 'Claude (API key)' }, WAIT)).toBeChecked()
    const signIn = screen.getByRole('radio', { name: 'Claude (Claude Code sign-in)' })
    expect(signIn).toHaveAccessibleDescription(/This build does not include the Claude sign-in engine/)
    expect(signIn).not.toHaveAccessibleDescription(/Needs Claude Code installed/)
    await user.click(signIn)
    expect(screen.queryByRole('button', { name: 'Test' })).not.toBeInTheDocument()
    expect(screen.queryByText('Uses the Claude Code sign-in on this PC, if you have it.')).not.toBeInTheDocument()
  })

  it('says the sign-in engine uses a Claude Code sign-in if there is one', async () => {
    const { user } = renderApp('firstrun', '#/')
    await user.click(await screen.findByRole('radio', { name: 'Claude (Claude Code sign-in)' }, WAIT))
    expect(screen.getByText('Uses the Claude Code sign-in on this PC, if you have it.')).toBeInTheDocument()
  })
})

describe('who wrote a text', () => {
  it('names the engine as it was when the summary was written', async () => {
    const { db } = renderApp('default', '#/meetings/1')
    const latest = db.summaries.findLast((s) => s.meeting_id === 1)
    if (!latest) throw new Error('no summary')
    latest.engine = 'openai'
    latest.engine_display_name = 'Old LLM'
    latest.destination = 'Old LLM (old.example.test)'
    expect(await screen.findByText(/^Written .* with Old LLM, /, undefined, WAIT)).toBeInTheDocument()
  })

  it('falls back to the engine as it is now for an older summary', async () => {
    const { db } = renderApp('default', '#/meetings/1')
    const latest = db.summaries.findLast((s) => s.meeting_id === 1)
    if (!latest) throw new Error('no summary')
    latest.engine = 'openai'
    expect(await screen.findByText(/^Written .* with llm\.example\.test, /, undefined, WAIT)).toBeInTheDocument()
  })
})

describe('when the engine list could not be loaded', () => {
  const broken = http.get(url('/engines'), () => HttpResponse.json({ detail: 'broken' }, { status: 500 }))
  const UNCHECKED = 'Where the text goes could not be checked.'

  it('says so in the new recording dialog instead of naming no destination', async () => {
    const { user } = renderApp('default', '#/', broken)
    const recorder = await screen.findByRole('region', { name: /^Recorder/ }, WAIT)
    await user.click(await within(recorder).findByRole('button', { name: 'New recording' }))
    const dialog = screen.getByRole('dialog', { name: 'New recording' })
    expect(await within(dialog).findByText(UNCHECKED, undefined, WAIT)).toBeInTheDocument()
  })

  it('says so next to a retry', async () => {
    renderApp('default', '#/meetings/3', broken)
    const status = await screen.findByRole('region', { name: 'Status' }, WAIT)
    expect(within(status).getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(await within(status).findByText(UNCHECKED, undefined, WAIT)).toBeInTheDocument()
  })
})
