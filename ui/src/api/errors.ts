export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

interface Issue {
  loc?: unknown
  msg?: unknown
}

/** Readable text for an error body: `{detail: string}`, or the 422 list of failed fields. */
export function problemText(status: number, body: unknown): string {
  const detail = isRecord(body) ? body.detail : undefined
  if (typeof detail === 'string' && detail.trim()) return sentence(detail)
  if (Array.isArray(detail) && detail.length > 0) {
    return detail
      .map((issue: Issue) => {
        const loc = Array.isArray(issue.loc) ? issue.loc.filter((p) => p !== 'body').join('.') : ''
        const msg = typeof issue.msg === 'string' ? issue.msg : 'invalid value'
        return loc ? `${loc}: ${msg}` : msg
      })
      .join('; ')
  }
  if (status === 401) return 'The service did not accept the access token.'
  if (status === 0) return 'The service could not be reached.'
  return `The service answered with status ${status}.`
}

export function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof TypeError) return 'The service could not be reached. Is it running?'
  if (error instanceof Error) return error.message
  return 'Something went wrong.'
}

function sentence(text: string): string {
  const trimmed = text.trim()
  const first = trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
  return /[.!?]$/.test(first) ? first : `${first}.`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
