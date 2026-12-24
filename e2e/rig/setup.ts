import { join } from 'node:path'
import { DIST, need, PYTHON } from './paths.ts'

/** Says at once what is missing, before any test starts. */
export default function setup() {
  need(PYTHON, 'run "uv sync --frozen --extra transcribe --extra openvino --extra claude-api --extra secrets" in service/')
  need(join(DIST, 'index.html'), 'run "npm ci" and "npm run build" in ui/')
}
