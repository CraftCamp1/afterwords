// Points the download buttons at the newest installer and shows its version and size. Without this
// script, or when GitHub does not answer, the buttons open the release page instead.
const API = 'https://api.github.com/repos/miapb/afterwords/releases/latest'
const FILES = 'https://github.com/miapb/afterwords/releases/download/'

async function showRelease() {
  const response = await fetch(API, { headers: { accept: 'application/vnd.github+json' } })
  if (!response.ok) return
  const release = await response.json()
  const installer = release.assets.find((asset) => /^AfterWords_[\d.]+_x64-setup\.exe$/.test(asset.name))
  if (!installer?.browser_download_url.startsWith(FILES)) return

  for (const button of document.querySelectorAll('[data-download]')) button.href = installer.browser_download_url
  const label = document.querySelector('[data-release]')
  if (!label) return
  label.textContent = `Version ${release.tag_name.replace(/^v/, '')}, ${Math.round(installer.size / 1e6)} MB.`
  label.hidden = false
}

showRelease().catch(() => {})
