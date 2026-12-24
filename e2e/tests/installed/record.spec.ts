import type { App } from '../../rig/app.ts'
import { powershell, type InstalledApp } from '../../rig/installed-app.ts'
import { judgeTrack } from '../../rig/judge.ts'
import { expect, finished, mix, startRecording, stopRecording, test, written } from '../recordings/record.ts'

const wait = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000))
const state = async (app: App) => (await app.api<{ state: string }>('GET', '/recording/status')).state

test('Record works at once after opening, time after time', async ({ app, sound: _ }) => {
  for (let time = 0; time < 6; time++) {
    if (time) await (app as InstalledApp).restart()
    // Each new page asks for the list of microphones: while the recording starts, and again while it runs.
    await app.page.reload()
    const id = await startRecording(app)
    await app.page.reload()
    await wait(3)
    expect(await state(app)).toBe('recording')
    await stopRecording(app)
    await finished(app, id)
  }
  expect(app.log).not.toContain('stopped unexpectedly')
})

test.describe('without a network', () => {
  // As for everyone: what needs the network has to find out by itself that there is none.
  test.use({ env: { HF_HUB_OFFLINE: undefined } })

  test('Record, Pause and Stop work while the computer has no network', async ({ app, sound }) => {
    const { page } = app
    const { said, mic, system } = mix(app, 'call')
    const online = () => page.evaluate(() => navigator.onLine)
    expect(await online()).toBe(true)
    const cards = powershell(`(Get-NetAdapter | Where-Object Status -eq 'Up').Name -join '|'`).split('|')
    const names = cards.map((name) => `'${name}'`).join(', ')
    powershell(`Disable-NetAdapter -Name ${names} -Confirm:$false`)
    try {
      await expect.poll(online, { timeout: 30_000 }).toBe(false)
      const id = await startRecording(app)
      const playing = await sound.play(mic, system)
      await wait(said[3]!.end)
      await page.getByRole('button', { name: 'Pause recording' }).click()
      await expect.poll(() => state(app)).toBe('paused')
      await page.getByRole('button', { name: 'Resume recording' }).click()
      await expect.poll(() => state(app)).toBe('recording')
      await stopRecording(app)
      await expect.poll(() => state(app)).not.toBe('recording')
      playing.stop()
      await finished(app, id)
      expect(await online()).toBe(false)
      const lines = await written(app, id)
      for (const track of ['mic', 'system'] as const) expect(judgeTrack(track, said.slice(0, 4), lines).lost, track).toBeLessThan(0.15)
      // The page shows it too, so it is not only the service that goes on.
      await app.go(`/meetings/${id}`)
      await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible()
    } finally {
      powershell(`Enable-NetAdapter -Name ${names} -Confirm:$false`)
    }
  })
})
