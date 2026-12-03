/**
 * The hosts a person has agreed to send meeting text to, from a comparison or a question; host names
 * only. The key keeps its first name, so hosts accepted before questions existed still count.
 */
export const CLOUD_HOSTS_KEY = 'meetingnotes.compareCloudHosts'
// Code from the linked folders is asked about on its own: agreeing to send meeting text does not cover it.
export const CODE_CLOUD_HOSTS_KEY = 'meetingnotes.codeCloudHosts'
// The old single flag was given for Claude alone, so it no longer counts for any host.
const OLD_COMPARE_CLOUD_KEY = 'meetingnotes.compareCloudAcknowledged'

export function storedHosts(key = CLOUD_HOSTS_KEY): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value.filter((h): h is string => typeof h === 'string') : []
  } catch {
    return []
  }
}

/** Adds the host to the accepted ones; returns them all. */
export function acceptHost(host: string, key = CLOUD_HOSTS_KEY): string[] {
  const hosts = [...storedHosts(key).filter((h) => h !== host), host]
  try {
    localStorage.setItem(key, JSON.stringify(hosts))
    if (key === CLOUD_HOSTS_KEY) localStorage.removeItem(OLD_COMPARE_CLOUD_KEY)
  } catch {
    // Kept for this session only.
  }
  return hosts
}

// The sign-in engine has no host of its own, so its engine name stands in.
export const hostKey = (info: { host?: string | null; engine: string }) => info.host ?? info.engine
