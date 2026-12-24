import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { DIST, E2E, need, PYTHON, SEEDED } from './paths.ts'

export default function setup() {
  need(PYTHON, 'run "uv sync --frozen --extra transcribe --extra openvino --extra claude-api --extra secrets" in service/')
  need(join(DIST, 'index.html'), 'run "npm ci" and "npm run build" in ui/')
  rmSync(SEEDED, { recursive: true, force: true })
  execFileSync(PYTHON, [join(E2E, 'rig', 'seed.py'), SEEDED], { stdio: 'inherit' })
}
