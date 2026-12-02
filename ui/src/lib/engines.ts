import type { EngineName } from '../api/types'

export interface EngineInfo {
  name: EngineName
  label: string
  cloud: boolean
}

export const ENGINES: Record<EngineName, EngineInfo> = {
  ollama: { name: 'ollama', label: 'Free, on this PC', cloud: false },
  claude: { name: 'claude', label: 'Fast, cloud', cloud: true },
}

export const ENGINE_LIST: readonly EngineInfo[] = [ENGINES.claude, ENGINES.ollama]

export const CLOUD_NOTICE = 'The transcript and your notes are sent to Claude to write the summary.'

export const SPACES = [
  { value: 'work', label: 'Work' },
  { value: 'personal', label: 'Personal' },
] as const
