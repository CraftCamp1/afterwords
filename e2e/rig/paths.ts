import { existsSync } from 'node:fs'
import { join } from 'node:path'

export const REPO = join(import.meta.dirname, '..', '..')
export const E2E = join(REPO, 'e2e')
export const OUT = join(E2E, 'out')
export const DIST = process.env.E2E_UI ?? join(REPO, 'ui', 'dist')
/** A data folder with the invented meetings of seed.py; every test gets a copy. */
export const SEEDED = join(OUT, 'seeded')

/** The speaker models, which the app downloads once; all tests share them. */
export const MODELS = join(OUT, 'models')

/** The Python of the service's own environment (`uv sync` in service/). */
export const PYTHON = join(REPO, 'service', '.venv', ...(process.platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python']))

export function need(path: string, how: string) {
  if (!existsSync(path)) throw new Error(`${path} is missing: ${how}`)
}
