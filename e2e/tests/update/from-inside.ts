import { expect, type App } from '../../rig/app.ts'
import { appProcesses, installedVersion, type InstalledApp } from '../../rig/installed-app.ts'

// Letters that are not in every character set, because they must survive too.
const TITLE = 'Åpning av bakeriet'
const NOTE = '# Kept by the update\n\n- Blåbær og kaffe'
const DECISION = 'Buy the oven in Voss'

/** What the meeting holds, in words that mean the same in both versions. */
async function kept(app: App, id: number) {
  const { meeting, note } = await app.api<{ meeting: { title: string }; note: string }>('GET', `/meetings/${id}`)
  const decisions = JSON.stringify(await app.api('GET', `/meetings/${id}/decisions`))
  return { title: meeting.title, note, series: JSON.stringify(meeting).includes('Bakery meetings'), decision: decisions.includes(DECISION) }
}

/**
 * Makes a meeting in an app that was just installed, updates the app as a person does, and looks for the meeting in
 * the new one. `offered` is the version the app is offered, `installed` the one Windows shows after it.
 */
export async function updateFromInside(app: InstalledApp, offered: string, installed: string) {
  await app.api('PATCH', '/engines/openai', { base_url: app.summaries.url, model: 'invented' })
  await app.api('POST', '/setup', { default_engine: 'openai' })
  const { id } = await app.api<{ id: number }>('POST', '/meetings', { title: TITLE })
  await app.api('PUT', `/meetings/${id}/note`, { body_markdown: NOTE })
  const series = await app.api<{ id: number }>('POST', '/series', { name: 'Bakery meetings', kind: 'other' })
  await app.api('PUT', `/meetings/${id}/series`, { series_id: series.id })
  await app.api('POST', `/meetings/${id}/decisions`, { kind: 'agreed', text: DECISION })
  const before = { title: TITLE, note: NOTE, series: true, decision: true }
  expect(await kept(app, id)).toEqual(before)

  await app.page.reload()
  await app.go('/settings/updates')
  await app.page.getByRole('button', { name: 'Check for updates' }).click()
  await expect(app.page.getByText(`AfterWords ${offered} is ready to install.`)).toBeVisible({ timeout: 40_000 })
  const old = app.process
  await app.page.locator('#updates').getByRole('button', { name: 'Restart and update' }).click()
  await expect
    .poll(() => appProcesses().filter((process) => process !== old).length, { timeout: 7 * 60_000, intervals: [1000] })
    .toBe(1)
  await app.attach(appProcesses()[0]!)

  expect(installedVersion()).toBe(installed)
  expect(await kept(app, id)).toEqual(before)
  await app.go(`/meetings/${id}`)
  await expect(app.page.getByRole('main').getByText(TITLE).first()).toBeVisible()
}
