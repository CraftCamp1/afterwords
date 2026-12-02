export interface Connection {
  baseUrl: string
  token: string
}

export const MOCK_CONNECTION: Connection = { baseUrl: 'http://127.0.0.1:8765', token: 'mock-token-not-secret' }

/**
 * Where the service runs and its token. The one place that knows.
 *
 * Tauri: the shell starts `meetingnotes serve`, reads its first stdout line and hands
 * `{port, token}` to the webview; plug that in at the marked line below. Keep the token in memory
 * only: never localStorage, never a log line.
 */
export function getConnection(): Promise<Connection> {
  // Tauri: return the values the shell injects, e.g. `return invoke<Connection>('connection')`.
  if (import.meta.env.MODE === 'mock') return Promise.resolve(MOCK_CONNECTION)
  // DEV is false in a build, so the dev token is dropped from the bundle with this branch.
  if (import.meta.env.DEV) {
    const baseUrl = import.meta.env.VITE_MEETINGNOTES_URL
    const token = import.meta.env.VITE_MEETINGNOTES_TOKEN
    if (baseUrl && token) return Promise.resolve({ baseUrl: baseUrl.replace(/\/+$/, ''), token })
    return Promise.reject(
      new ConnectionError(
        'VITE_MEETINGNOTES_URL and VITE_MEETINGNOTES_TOKEN are not set. Copy .env.example to .env.local and fill them in.',
      ),
    )
  }
  return Promise.reject(new ConnectionError('No connection to the service is configured in this build.'))
}

export class ConnectionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConnectionError'
  }
}
