import { afterEach, expect, it, vi } from 'vitest'
import { isLinux, keyStore } from './system'

const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'

const run = (agent: string, desktop: boolean) => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)
  vi.stubGlobal('isTauri', desktop)
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('names the password store of the system the app runs on', () => {
  run(LINUX, true)
  expect(isLinux()).toBe(true)
  expect(keyStore()).toBe("your desktop's password store")
  run(WINDOWS, true)
  expect(keyStore()).toBe('Windows Credential Manager')
})

it('takes a browser tab for Windows, so pictures made on Linux show what most people see', () => {
  run(LINUX, false)
  expect(isLinux()).toBe(false)
})
