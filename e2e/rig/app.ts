import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test as base, expect, type Page, type TestInfo } from '@playwright/test'
import { serveFiles } from './files.ts'
import { DIST, MODELS, SEEDED } from './paths.ts'
import { Service } from './service.ts'
import { desktopShell } from './shell.ts'
import { SummaryService } from './summary-service.ts'

/**
 * What the app starts with: the invented meetings of seed.py, no meetings but the setup done, or nothing
 * at all, as after a new install.
 */
export type Start = 'meetings' | 'empty' | 'new'

export class App {
  readonly page: Page
  readonly folder: string
  readonly summaries: SummaryService
  /** What the system's folder and file dialogs answer. */
  picks: string | null = null
  /** The pages the app opened in the person's browser. */
  readonly opened: string[] = []
  #service: Service
  #origin: string
  #env: NodeJS.ProcessEnv

  private constructor(page: Page, folder: string, summaries: SummaryService, service: Service, origin: string, env: NodeJS.ProcessEnv) {
    this.page = page
    this.folder = folder
    this.summaries = summaries
    this.#service = service
    this.#origin = origin
    this.#env = env
  }

  get data() {
    return join(this.folder, 'data')
  }

  static async start(page: Page, folder: string, origin: string, summaries: SummaryService, start: Start, env: NodeJS.ProcessEnv) {
    const data = join(folder, 'data')
    if (start === 'meetings') cpSync(SEEDED, data, { recursive: true })
    else mkdirSync(data, { recursive: true })
    // Nothing of the PC the tests run on: a port that no program uses, and a folder of the test.
    const apart = { ollama_url: 'http://127.0.0.1:9', logseq_api_url: 'http://127.0.0.1:9', export_dir: join(folder, 'exports') }
    const ready = { setup_done: true, default_engine: 'openai', openai_base_url: summaries.url, openai_model: 'invented' }
    writeFileSync(join(data, 'settings.json'), JSON.stringify(start === 'new' ? { ...apart, setup_done: false } : { ...apart, ...ready }))
    mkdirSync(MODELS, { recursive: true })
    symlinkSync(MODELS, join(data, 'models'), 'junction')
    const app = new App(page, folder, summaries, await Service.start(folder, origin, env), origin, env)
    await page.exposeFunction('rigShell', (command: string, args: Record<string, unknown>) => app.#shell(command, args))
    await page.addInitScript(desktopShell)
    await page.goto(origin)
    await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible()
    return app
  }

  /** One call to the service, for what a test prepares or checks outside the window. */
  api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
    return this.#service.call<T>(method, path, body)
  }

  /** Opens a place in the app, such as '/action-items' or '/meetings/1'. */
  async go(place: string) {
    await this.page.evaluate((hash) => (window.location.hash = hash), `#${place}`)
  }

  /** Waits until no meeting is being worked on. */
  async idle() {
    await expect
      .poll(async () => (await this.api<{ jobs: unknown[] }>('GET', '/events/state')).jobs, { timeout: 50_000 })
      .toEqual([])
  }

  /** Quits the service and starts it again, as closing and opening the app does. */
  async restart(whileClosed: () => void = () => undefined) {
    await this.#service.stop()
    whileClosed()
    this.#service = await Service.start(this.folder, this.#origin, this.#env)
    await this.page.reload()
  }

  /** The service is killed in the middle of what it does, and the app is opened again. */
  async crash() {
    await this.#service.kill()
    this.#service = await Service.start(this.folder, this.#origin, this.#env)
    await this.page.reload()
  }

  async stop() {
    await this.#service.stop()
  }

  get log() {
    return readFileSync(join(this.folder, 'service.log'), 'utf8')
  }

  async #shell(command: string, args: Record<string, unknown>): Promise<unknown> {
    switch (command) {
      case 'connection':
        return this.#service.connection
      case 'service_status':
        return { state: 'running' }
      case 'restart_to_restore':
        // As the shell: the answer comes at once, and the page hears when the service is there again.
        void this.#restartForPage()
        return undefined
      case 'pick_folder':
      case 'pick_audio_file':
        return this.picks
      case 'open_page':
        this.opened.push(String(args.page))
        return undefined
      case 'check_for_update':
        return { state: 'up_to_date', current: 'test' }
      case 'pending_update':
      case 'notes_flushed':
      case 'open_main':
        return null
      default:
        throw new Error(`The page asked the shell for "${command}", which the rig does not know. Add it to rig/app.ts.`)
    }
  }

  /** Makes a series, with a type for its meetings by the name a person sees, such as "Standup". */
  async newSeries(name: string, type?: string) {
    const templates = type ? await this.api<{ id: number; kind: string; label: string }[]>('GET', '/templates') : []
    const found = templates.find((template) => template.kind === 'summary' && template.label === type)
    if (type && !found) throw new Error(`There is no meeting type "${type}"`)
    return this.api<{ id: number }>('POST', '/series', { name, type_id: found?.id })
  }

  async #restartForPage() {
    await this.#tell('service-status', { state: 'starting' })
    await this.#service.stop()
    this.#service = await Service.start(this.folder, this.#origin, this.#env)
    await this.#tell('service-status', { state: 'running' })
  }

  async #tell(event: string, payload: unknown) {
    await this.page.evaluate(
      ([name, value]) => (window as unknown as { rigEmit: (event: unknown, payload: unknown) => void }).rigEmit(name, value),
      [event, payload],
    )
  }
}

/** Faults that the page or the service wrote down while the test ran. */
function faults(page: Page) {
  const seen: string[] = []
  page.on('pageerror', (error) => seen.push(`page: ${error.message}`))
  page.on('console', (message) => {
    // A refused request is written by the browser itself, and the tests ask for some.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      seen.push(`console: ${message.text()}`)
    }
  })
  return seen
}

async function keepLog(app: App, testInfo: TestInfo) {
  await testInfo.attach('service.log', { body: app.log, contentType: 'text/plain' })
}

export const test = base.extend<{ start: Start; env: NodeJS.ProcessEnv; app: App }, { ui: { origin: string } }>({
  ui: [
    async ({}, use) => {
      const files = await serveFiles(DIST)
      await use(files)
      files.stop()
    },
    { scope: 'worker' },
  ],
  start: ['meetings', { option: true }],
  env: async ({}, use) => use({}),
  viewport: { width: 1280, height: 820 },
  actionTimeout: 10_000,
  screenshot: 'only-on-failure',
  app: async ({ page, ui, start, env }, use, testInfo) => {
    const folder = testInfo.outputPath('app')
    const seen = faults(page)
    const summaries = await SummaryService.start()
    const app = await App.start(page, folder, ui.origin, summaries, start, env)
    await use(app)
    try {
      await app.stop()
    } finally {
      await keepLog(app, testInfo)
      summaries.stop()
    }
    expect(seen, 'errors in the page').toEqual([])
    expect(app.log, 'the service had an error that it did not expect').not.toContain('Traceback')
  },
})

export { expect }
