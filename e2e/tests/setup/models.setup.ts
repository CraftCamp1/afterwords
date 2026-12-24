import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { OUT, PYTHON } from '../../rig/paths.ts'

test('the speech model is on this computer', async () => {
  test.setTimeout(20 * 60_000)
  const data = join(OUT, 'model-download')
  mkdirSync(data, { recursive: true })
  // It stops when nobody holds its input open, so it never goes on after the tests.
  const download = spawn(PYTHON, ['-m', 'meetingnotes.cli', 'speech-model'], {
    env: { ...process.env, MEETINGNOTES_DATA_DIR: data },
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  expect((await once(download, 'exit'))[0]).toBe(0)
})
