import type { RecordingLevels } from '../api/types'

/** Splits server-sent event text into the JSON of each complete `data:` event and what is left over. */
export function parseEvents(buffer: string): { events: unknown[]; rest: string } {
  const blocks = buffer.replace(/\r\n?/g, '\n').split('\n\n')
  const rest = blocks.pop() ?? ''
  const events: unknown[] = []
  for (const block of blocks) {
    const data = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n')
    if (!data) continue
    try {
      events.push(JSON.parse(data))
    } catch {
      // A broken event is skipped; the next one comes a tenth of a second later.
    }
  }
  return { events, rest }
}

export function isLevels(value: unknown): value is RecordingLevels {
  const source = (v: unknown) =>
    typeof v === 'object' && v != null && typeof (v as { level?: unknown }).level === 'number' && typeof (v as { signal?: unknown }).signal === 'boolean'
  return typeof value === 'object' && value != null && source((value as { mic?: unknown }).mic) && source((value as { system?: unknown }).system)
}

/** Middle bars reach higher, so one level reads as a voice shape. */
const SHAPE = [0.55, 0.85, 1, 0.75, 0.5]
const MIN_SCALE = 0.15

/** Each bar's height as a fraction of the meter, never below a resting dot. */
export function barScales(level: number): number[] {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0))
  return SHAPE.map((weight) => Math.max(MIN_SCALE, clamped * weight))
}

/** The quiet hint for a silent microphone. A silent PC is normal (nobody else is talking), so it gets none. */
export function noSignalText(levels: RecordingLevels | null): string | null {
  return levels && !levels.mic.signal ? 'No sound from the microphone' : null
}
