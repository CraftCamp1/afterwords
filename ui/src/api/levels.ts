import { useEffect, useState } from 'react'
import { isLevels, parseEvents } from '../lib/levels'
import { getConnection } from './connection'
import type { RecordingLevels } from './types'

const RECONNECT_MS = 1000

/**
 * The recorder's level meters from the service's event stream, while `active`. At most one reading
 * per `minIntervalMs` reaches the page. Meters are decoration: a failed stream is retried quietly.
 */
export function useRecordingLevels(active: boolean, minIntervalMs: number): RecordingLevels | null {
  const [levels, setLevels] = useState<RecordingLevels | null>(null)
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let shownAt = -Infinity
    void streamLevels(controller.signal, (reading) => {
      const now = performance.now()
      // Some slack, so readings that arrive a little early are not dropped every other time.
      if (now - shownAt < minIntervalMs * 0.8) return
      shownAt = now
      setLevels(reading)
    })
    return () => {
      controller.abort()
      setLevels(null)
    }
  }, [active, minIntervalMs])
  return active ? levels : null
}

async function streamLevels(signal: AbortSignal, onReading: (levels: RecordingLevels) => void) {
  while (!signal.aborted) {
    try {
      const { baseUrl, token } = await getConnection()
      const response = await globalThis.fetch(`${baseUrl}/recording/levels`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
        signal,
      })
      if (response.ok && response.body) await readEvents(response.body, onReading)
    } catch {
      // Aborted, or the service is away: the state poll says so, not the meters.
    }
    await wait(RECONNECT_MS, signal)
  }
}

async function readEvents(body: ReadableStream<Uint8Array>, onReading: (levels: RecordingLevels) => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return
    const { events, rest } = parseEvents(buffer + decoder.decode(value, { stream: true }))
    buffer = rest
    const latest = events.filter(isLevels).at(-1)
    if (latest) onReading(latest)
  }
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once: true })
    function done() {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
  })
}
