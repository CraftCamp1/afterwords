// Temporary, only on a throwaway GitHub machine. node run.mjs update|setup|record
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { connect as tcp } from 'node:net'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright-core')
const { tour } = require('./ui.cjs')
const { tourNew } = require('./tour-new.cjs')
if (process.platform !== 'win32' || !process.env.GITHUB_ACTIONS) throw new Error('Only on a GitHub Windows machine')

const LOCAL = process.env.LOCALAPPDATA
const DATA = join(LOCAL, 'MeetingNotes')
const LOGS = join(LOCAL, 'app.afterwords.desktop', 'logs')
const here = import.meta.dirname
const setupIn = (dir) => { const n = readdirSync(dir).find((f) => f.endsWith('-setup.exe')); return resolve(dir, n) }
const step = (s) => console.log(`\n==> ${s}`)
let failures = 0
const t = async (name, run) => {
  try { const v = await run(); console.log(`ok    ${name}${v ? ': ' + v : ''}`) }
  catch (e) { failures++; console.log(`FAIL  ${name}: ${String(e.message).split('\n').slice(0, 6).join(' | ')}`); await shot('fail-' + name.replace(/\W+/g, '-').slice(0, 40)).catch(() => {}) }
}
const ok = (v, what) => { if (!v) throw new Error(what) }

function ps(script, timeout = 120_000) {
  return execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
    `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; ${script}\nexit 0`], { encoding: 'utf8', timeout }).trim()
}
const WIN = `Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class W {
  delegate bool Each(IntPtr w, IntPtr u);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr u);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowTextW(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr w, IntPtr a, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeoutW(IntPtr w, uint m, IntPtr a, IntPtr l, uint f, uint ms, out IntPtr r);
  public static void End(uint want) { EnumWindows((w,u)=>{uint p;IntPtr r;GetWindowThreadProcessId(w,out p);if(p==want)SendMessageTimeoutW(w,0x16,(IntPtr)1,IntPtr.Zero,0,40000,out r);return true;},IntPtr.Zero);}
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr w, uint m, IntPtr a, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr GetDlgItem(IntPtr w, int id);
  static IntPtr Find(uint want,string cls) { var hit=IntPtr.Zero; EnumWindows((w,u)=>{uint p;GetWindowThreadProcessId(w,out p);var s=new StringBuilder(200);GetClassNameW(w,s,200);if((want==0||p==want)&&s.ToString()==cls){hit=w;return false;}return true;},IntPtr.Zero); return hit; }
  public static bool Tray(uint pid) { var w=Find(pid,"tray_icon_app"); PostMessageW(w,6002,IntPtr.Zero,(IntPtr)0x205); return w!=IntPtr.Zero; }
  public static void Key(uint pid,int vk) { PostMessageW(Find(pid,"tray_icon_app"),0x100,(IntPtr)vk,IntPtr.Zero); }
  public static string Box(uint pid) { var w=Find(pid,"#32770"); if(w==IntPtr.Zero||!IsWindowVisible(w)) return ""; var s=new StringBuilder(2000); GetWindowTextW(GetDlgItem(w,0xFFFF),s,2000); return s.ToString(); }
  public static void Answer(uint pid,int id) { PostMessageW(Find(pid,"#32770"),0x111,(IntPtr)id,IntPtr.Zero); }
  public static bool Shown(uint want) { bool v=false; EnumWindows((w,u)=>{uint p;GetWindowThreadProcessId(w,out p);var s=new StringBuilder(200);GetWindowTextW(w,s,200);if(p==want&&IsWindowVisible(w)&&s.ToString()=="AfterWords")v=true;return true;},IntPtr.Zero); return v; }
  public static void Size(uint want,int cx,int cy) { EnumWindows((w,u)=>{uint p;GetWindowThreadProcessId(w,out p);var s=new StringBuilder(200);GetWindowTextW(w,s,200);if(p==want&&IsWindowVisible(w)&&s.ToString().Contains("AfterWords"))SetWindowPos(w,IntPtr.Zero,0,0,cx,cy,4);return true;},IntPtr.Zero);}
}
'@
`
const print = (name, jpeg) => { const s = jpeg.toString('base64'); console.log(`IMG ${name} ${s.length}`); for (let i = 0; i < s.length; i += 8000) console.log(`IMGD ${s.slice(i, i + 8000)}`) }
let browser, page, pid
const shot = async (name) => print(name, await page.screenshot({ type: 'jpeg', quality: 45, scale: 'css' }))
const desktop = (name) => {
  const f = join(process.env.RUNNER_TEMP, 'desk.jpg')
  ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$b.Size); $i.Save('${f}',[Drawing.Imaging.ImageFormat]::Jpeg)`)
  print(name, readFileSync(f))
}
async function until(what, seconds, probe) {
  const end = Date.now() + seconds * 1000
  let last = ''
  while (Date.now() < end) { try { const v = await probe(); if (v) return v } catch (e) { last = e.message } await sleep(500) }
  throw new Error(`waited ${seconds} s for ${what} (${last.split('\n')[0]})`)
}
const appDir = () => ps(`(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AfterWords').InstallLocation.Trim('"')`)
const appVersion = () => ps(`(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AfterWords').DisplayVersion`)
const appPid = () => Number(ps(`(Get-Process afterwords -ErrorAction SilentlyContinue | Select-Object -First 1).Id`)) || null
async function attach() {
  await browser?.close().catch(() => {})
  browser = await until('the window', 120, () => chromium.connectOverCDP('http://127.0.0.1:9333'))
  page = await until('the page', 60, () => browser.contexts()[0].pages().find((p) => p.url().includes('tauri.localhost')))
  pid = appPid()
  await until('the service', 180, async () => (await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('service_status'))).state === 'running')
  await sleep(2500)
}
async function start(env = {}) { spawn(join(appDir(), 'afterwords.exe'), [], { stdio: 'ignore', detached: true, env: { ...process.env, ...env } }).unref(); await attach() }
// A line of 20 MB/s for everything outside this machine, as at home rather than in a data centre.
const SLOW = { HTTPS_PROXY: 'http://127.0.0.1:8799', HTTP_PROXY: 'http://127.0.0.1:8799', NO_PROXY: '127.0.0.1,localhost' }
let passed = 0
function slowLine() {
  let budget = 0; const waiting = []; setInterval(() => { budget = Math.min(budget + 1_000_000, 2_000_000); while (budget > 0 && waiting.length) waiting.shift()() }, 50).unref()
  createServer().on('connect', (req, client, head) => {
    const [host, port] = req.url.split(':'); const far = tcp(port, host, () => { client.write('HTTP/1.1 200 OK\r\n\r\n'); far.write(head); client.pipe(far) })
    far.on('data', (d) => { budget -= d.length; passed += d.length; if (budget <= 0) { far.pause(); waiting.push(() => far.resume()) } client.write(d) })
    far.on('end', () => client.end()); for (const x of [far, client]) x.on('error', () => { far.destroy(); client.destroy() })
  }).listen(8799, '127.0.0.1')
}
async function quit() {
  await browser.close().catch(() => {}); browser = null
  ps(`${WIN}[W]::End(${pid})`)
  await until('the app to end', 60, () => !appPid())
}
const api = async (method, path, body) => {
  const c = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('connection'))
  const r = await fetch(c.baseUrl + path, { method, headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60_000) })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${text.slice(0, 300)}`)
  return text && JSON.parse(text)
}
const go = async (hash) => { await page.evaluate((h) => { location.hash = h }, hash); await sleep(700) }
const py = (...args) => execFileSync(join(appDir(), 'runtime', 'python.exe'), ['-B', ...args], { encoding: 'utf8', timeout: 180_000 })
const trayQuit = async (film) => {
  ok(ps(`${WIN}[W]::Tray(${pid}); Start-Sleep -Milliseconds 1200`) === 'True', 'no tray window'); desktop('tray-menu')
  // Up from nothing picks the last item, Quit.
  const f = join(process.env.RUNNER_TEMP, 'film')
  ps(`${WIN}Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; [W]::Key(${pid},0x26); Start-Sleep -Milliseconds 400; [W]::Key(${pid},0x0D)
    foreach($n in 1..${film ? 8 : 0}){ if(${film ? 1 : 0}){ $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$b.Size); $i.Save("${f}$n.jpg",[Drawing.Imaging.ImageFormat]::Jpeg); Start-Sleep -Milliseconds 120 } }`)
  if (film) for (let n = 1; n <= 8; n++) print(`${film}-${n}`, readFileSync(`${f}${n}.jpg`))
}
const box = () => ps(`${WIN}[W]::Box(${pid})`)
const log = () => { const f = join(LOGS, 'meetingnotes.log'); return existsSync(f) ? readFileSync(f, 'utf8') : '' }

ps(`$k='HKLM:\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'; New-Item -Force $k | Out-Null; Set-ItemProperty $k 'afterwords.exe' '--remote-debugging-port=9333'`)

const SUMMARY = `## Summary
The team went through the bakery opening.

## Decisions
- Open on 12 January.

## Action items
- Call the oven supplier - me - 2027-01-04
- Order the flour - Speaker 1 - not stated
`
createServer((req, res) => {
  let body = ''
  req.on('data', (d) => { body += d }).on('end', () => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'invented' }, { id: 'invented-large' }] }))
    const q = JSON.parse(body), text = /naming a meeting/.test(q.messages[0].content) ? 'Bakery opening in Bergen' : SUMMARY
    // As a model that thinks 900 tokens first: a lower limit leaves nothing for the answer.
    const cut = (q.max_tokens ?? q.max_completion_tokens ?? 1e9) < 900
    res.end(JSON.stringify({ id: 'x', object: 'chat.completion', model: q.model, usage: { prompt_tokens: 1339, completion_tokens: 950, total_tokens: 2289 }, choices: [{ index: 0, finish_reason: cut ? 'length' : 'stop', message: { role: 'assistant', content: cut ? '' : text } }] }))
  })
}).listen(8766, '127.0.0.1')

async function update() {
  const newSetup = setupIn('new'), oldSetup = setupIn('old')
  step('Install 0.2.0 and give it meetings')
  execFileSync(oldSetup, ['/S'], { timeout: 600_000 })
  mkdirSync('repo', { recursive: true }); writeFileSync('repo/oven.py', 'def oven():\n    return "Bergen"\n')
  execFileSync('git', ['init', '-q', 'repo'])
  console.log(py(join(here, 'seed.py'), DATA).trim(), appVersion())
  await start()
  await api('PATCH', '/engines/openai', { base_url: 'http://127.0.0.1:8766/v1', model: 'invented' })
  await api('POST', '/setup', { default_engine: 'openai' })
  const before = await api('GET', '/meetings')
  const contents = async () => { const out = []; for (const m of before) { const d = await api('GET', `/meetings/${m.id}`), tr = await api('GET', `/meetings/${m.id}/transcript`); out.push([d.summary?.body_markdown, tr.segments.map((x) => [x.start_ms, x.text]), tr.speakers.map((x) => [x.label, x.display_name])]) } return out }
  const held = await contents()

  step('Update from inside the app')
  const { version } = { version: '0.3.0' }
  execFileSync('npx', ['tauri', 'signer', 'sign', '-f', resolve('old/key/test.key'), '-p', 'throwaway', '--app-version', version, newSetup], { shell: true, stdio: 'inherit', cwd: resolve('packaging/signer') })
  const signature = readFileSync(`${newSetup}.sig`, 'utf8').trim()
  createServer((req, res) => {
    console.log('    asked for', req.url)
    if (req.url === '/latest.json') return res.end(JSON.stringify({ version, notes: 'QA', pub_date: new Date().toISOString(), platforms: { 'windows-x86_64': { signature, url: 'http://127.0.0.1:8765/setup.exe' } } }))
    res.end(readFileSync(newSetup))
  }).listen(8765, '127.0.0.1')
  await t('an update is offered', async () => {
    await go('#/settings/updates'); await page.getByRole('button', { name: 'Check for updates' }).click()
    await page.getByText('AfterWords 0.3.0 is ready to install. You have 0.2.0.').waitFor({ timeout: 40_000 }); await shot('old-update-offered')
  })
  const oldPid = pid, began = Date.now()
  await t('Restart and update installs 0.3 and opens it again', async () => {
    await page.locator('#updates').getByRole('button', { name: 'Restart and update' }).click()
    await sleep(4000); desktop('desktop-updating')
    await until('0.3.0 to be installed and open', 400, () => { const p = appPid(); return p && p !== oldPid && appVersion() === '0.3.0' })
    const took = Math.round((Date.now() - began) / 1000)
    await attach(); await shot('updated')
    return `${took} s`
  })
  if (appVersion() !== '0.3.0') { execFileSync(newSetup, ['/S'], { timeout: 600_000 }); await start() }
  await t('the meetings are the same after the update', async () => {
    const after = await api('GET', '/meetings')
    ok(JSON.stringify(after.map((m) => [m.id, m.title])) === JSON.stringify(before.map((m) => [m.id, m.title])), 'they differ')
    return String(after.length)
  })
  await t('the database is at version 30, and the summaries and transcripts are the same', async () => {
    const v = py('-c', "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute('pragma user_version').fetchone()[0], c.execute('pragma integrity_check').fetchone()[0], c.execute('select count(*) from segments').fetchone()[0], c.execute('select count(*) from summaries').fetchone()[0])", join(DATA, 'meetingnotes.db')).trim()
    ok(v.startsWith('30 ok '), v); ok(JSON.stringify(await contents()) === JSON.stringify(held), 'they differ'); return v
  })
  await t('Transcribe while recording is on after the update', async () => { ok((await api('GET', '/settings')).live_transcript === true, 'off') })

  step('Through the app')
  const results = await tour(page, shot)
  failures += results.filter(([good]) => !good).length
  failures += (await tourNew(page, shot, api, { only: /Reset|Select|panel|under Participants|just before|model is picked|tagged|changed meeting/ })).filter(([good]) => !good).length

  step('Window sizes')
  for (const [w, h] of [[960, 740], [720, 600]]) await t(`${w}x${h}`, async () => {
    ps(`${WIN}[W]::Size(${pid},${w},${h})`); await sleep(1200); await go('#/meetings/3'); await shot(`size-${w}`)
    const button = page.getByRole('button', { name: 'Transcript', exact: true })
    if (!(await page.locator('aside[aria-label=Transcript]:not([inert])').count())) await button.click()
    await sleep(800); await shot(`size-${w}-transcript`)
    const size = await page.evaluate(() => [innerWidth, innerHeight])
    await page.keyboard.press('Escape')
    return size.join('x')
  })
  ps(`${WIN}[W]::Size(${pid},1280,820)`); await sleep(1000)

  step('Restore, by clicking')
  const backups = resolve('backups'); mkdirSync(backups, { recursive: true })
  await t('back up now', async () => {
    await go('#/settings/backup')
    const field = page.getByRole('textbox', { name: 'Backup folder' }); await field.fill(backups); await field.press('Tab'); await sleep(1500)
    await page.getByRole('button', { name: 'Back up now' }).first().click()
    await until('the backup', 120, async () => { const b = await api('GET', '/backup'); return !b.running && b.last })
    await sleep(1500); await shot('backup-done')
  })
  const title = (await api('GET', '/meetings/1')).meeting.title
  await api('PATCH', '/meetings/1', { title: 'Changed after the backup' })
  await t('restore the backup from Settings', async () => {
    await page.locator('#backup').getByRole('button', { name: /^Restore/ }).first().click(); await sleep(400); await shot('restore-dialog')
    await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click()
    await until('the restored meetings', 120, async () => (await api('GET', '/meetings/1')).meeting.title === title)
    await attach(); await shot('restored')
  })
  await t('undo the restore', async () => {
    await go('#/settings/backup'); await page.getByRole('button', { name: 'Undo the restore' }).click(); await sleep(400)
    await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click()
    await until('the change to be back', 120, async () => (await api('GET', '/meetings/1')).meeting.title === 'Changed after the backup')
    await attach(); await go('#/settings/backup'); await shot('undone')
  })
  await t('a damaged database gives the recovery screen, and a copy brings the meetings back', async () => {
    await quit()
    const db = join(DATA, 'meetingnotes.db'); const bytes = readFileSync(db); bytes.fill(0x55, 0, 8192); writeFileSync(db, bytes)
    for (const s of ['-wal', '-shm']) if (existsSync(db + s)) writeFileSync(db + s, '')
    await start(); await page.getByText('Your meetings could not be opened').waitFor({ timeout: 20_000 }); await shot('recovery')
    await page.getByRole('main').getByRole('button', { name: /^Restore/ }).first().click(); await sleep(400); await shot('recovery-dialog')
    await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click()
    await until('the meetings', 120, async () => (await api('GET', '/meetings')).length === before.length)
    await attach(); await shot('recovered')
  })
}


const MIC = `foreach($r in 'HKCU:','HKLM:'){ $k="$r\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone"; foreach($p in $k,"$k\\NonPackaged"){ if(-not(Test-Path $p)){New-Item -Force $p|Out-Null}; Set-ItemProperty $p Value Allow } }`

async function setup() {
  step('A new install'); execFileSync(setupIn('new'), ['/S'], { timeout: 600_000 }); slowLine(); await start(SLOW)
  await t('the setup page opens by itself', async () => { await page.getByRole('heading', { name: 'Choose a summary engine' }).waitFor({ timeout: 20_000 }); await shot('setup') })
  const engines = await page.getByRole('radio').count()
  for (let i = 0; i < engines; i++) await t(`setup, choice ${i + 1}`, async () => {
    const r = page.getByRole('radio').nth(i); await r.click(); await sleep(700); await page.mouse.move(700, 500); await shot(`setup-${i + 1}`)
    const name = await r.evaluate((el) => document.getElementById(el.getAttribute('aria-labelledby')).textContent)
    const services = page.getByRole('main').getByRole('button').or(page.getByRole('main').getByRole('radio')).filter({ hasText: /^(OpenAI|OpenRouter|Groq|Mistral|LM Studio.*)$/ })
    const got = []; for (let k = 0; k < await services.count(); k++) { const c0 = Date.now(); await services.nth(k).click(); await until('the mark on the choice', 15, async () => (await services.nth(k).getAttribute('aria-pressed')) === 'true' || (await services.nth(k).getAttribute('aria-checked')) === 'true'); const ms = Date.now() - c0; if (/LM Studio/.test(await services.nth(k).innerText())) { const said = await page.getByText('Looking for LM Studio on this PC').count(); await shot('lm-studio-at-once'); console.log(`    LM Studio marked after ${ms} ms, says it is looking: ${said}`); ok(said, 'does not say that it is looking') } await until('the choice', 15, async () => (await page.getByRole('heading', { name: /^Set up/ }).innerText()).includes((await services.nth(k).innerText()).replace(' (this PC)', ''))); ok(ms < 1500, `choice ${k + 1} was marked after ${ms} ms`); got.push((await services.nth(k).innerText()) + ` (${Date.now() - c0} ms)` + ': ' + (await page.locator('a[target=_blank]').evaluateAll((a) => a.map((x) => x.href))).join(' ')); await shot(`setup-${i + 1}-${k + 1}`) }
    return name + ' ' + got.join(' || ')
  })
  await t('a page of the guide opens in the browser', async () => {
    await page.getByRole('radio').filter({ has: page.locator(':scope') }).first().waitFor()
    const claude = page.getByRole('radio', { name: /Claude/ }); await claude.click(); await sleep(500)
    const link = page.locator('a[target=_blank]').first(), url = await link.getAttribute('href'); await link.click(); await sleep(6000); desktop('browser')
    const seen = ps(`(Get-CimInstance Win32_Process | ? { $_.Name -match 'msedge.exe|chrome.exe|firefox.exe' } | % CommandLine) -join "\`n"`)
    ok(!(await page.getByText('The browser did not open').count()), 'the app says it did not open'); ok(seen.includes(new URL(url).host), 'no browser with ' + url + ': ' + seen.slice(0, 300)); ps('Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force'); return url
  })
  await t('a wrong key says so in plain words', async () => {
    await page.locator('input[type=password]').first().fill('sk-ant-not-a-real-key-0000'); await page.getByRole('button', { name: 'Save key' }).click(); await sleep(9000); await shot('wrong-key')
    const text = await page.getByRole('main').innerText(); console.log('   ', text.match(/[^\n]*(not accept|refused|wrong|invalid|rejected)[^\n]*/gi)?.join(' | ')); ok(/not accept|refused|wrong|invalid|rejected/i.test(text), 'nothing about it')
  })
  await t('the speech model is downloaded with its progress shown', async () => {
    await page.getByRole('button', { name: 'Download now' }).click(); const seen = new Set(), t0 = Date.now(), line = []
    await until('the model', 600, async () => { const x = (await page.getByRole('main').innerText()).match(/Downloading[^\n]*|The speech model is on this PC[^\n]*|Not downloaded[^\n]*/); if (x) { if (!seen.has(x[0]) && seen.size === 3) await shot('download'); seen.add(x[0]) } line.push(`${((Date.now() - t0) / 1000).toFixed(0)}s ${x?.[0].match(/\d+ of|on this/)?.[0]} (${Math.round(passed / 1e6)})`); ok(!/Not downloaded/.test(x?.[0]), x?.[0]); return /on this PC/.test(x?.[0]) })
    console.log('    ' + line.filter((_, i) => i % 4 === 0).join(', ')); ok(seen.size > 15, [...seen].join(' ; ')); return `${Math.round((Date.now() - t0) / 1000)} s, ${seen.size} different texts`
  })
  await t('setup can be finished with a service, and does not come back', async () => {
    await api('PATCH', '/engines/openai', { base_url: 'http://127.0.0.1:8766/v1', model: 'invented' }); await page.reload(); await sleep(2500)
    await page.getByRole('radio').last().click(); await sleep(1500); const radios = await page.getByRole('radio').count()
    for (let i = 0; i < radios; i++) { await page.getByRole('radio').nth(i).click(); await sleep(800); if ((await page.getByRole('button', { name: 'Finish' }).getAttribute('aria-disabled')) !== 'true') break }
    await shot('ready'); await page.getByRole('button', { name: 'Finish' }).click(); await sleep(1500); await shot('finished'); ok(!(await page.getByRole('heading', { name: 'Choose a summary engine' }).count()), 'still there')
  })
  await t('Quit from the tray with the window open', async () => {
    await go('#/'); await sleep(500); const t0 = Date.now(); await trayQuit('quit')
    await until('the app to end', 40, () => !appPid()); await sleep(500); desktop('quit-after'); browser = null
    ok(!ps(`(Get-Process python -ErrorAction SilentlyContinue | ? Path -like '*AfterWords*').Count`).replace('0', ''), 'its service is still there'); return `${Date.now() - t0} ms, with the pictures`
  })
  await t('it starts again as it was', async () => { await start(); ok(!(await page.getByRole('heading', { name: 'Choose a summary engine' }).count()), 'setup again') })
}

const TALK = ['Good morning. Let us go through the opening of the bakery in Bergen, and see what is missing before January.', 'Good morning. The second oven comes from the supplier in Voss, and it arrives on Thursday afternoon.', 'That is good. We open on the twelfth of January, and I will call the oven supplier tomorrow to be sure.', 'Then I will order the flour. We need two hundred kilos for the first week, and some rye for the dark bread.', 'Agreed. Who prints the menus? The prices changed again last week, so the old ones cannot be used.', 'I will do that on Friday, when the prices are ready. Anna can help me with the pictures.', 'We also need someone at the counter for the first two weekends. I can take the Saturday myself.', 'Then I take the Sunday. The electrician comes on Monday to look at the lights over the counter.']
async function live() {
  console.log('processor:', ps('(Get-CimInstance Win32_Processor | Select-Object -First 1 | ForEach-Object { "$($_.Name), $($_.NumberOfLogicalProcessors) threads" })'))
  ps(MIC); step('Install'); execFileSync(setupIn('new'), ['/S'], { timeout: 600_000 }); console.log(py(join(here, 'seed.py'), DATA).trim()); await start()
  await api('PATCH', '/engines/openai', { base_url: 'http://127.0.0.1:8766/v1', model: 'invented' }); await api('POST', '/setup', { default_engine: 'openai' })
  await api('PATCH', '/settings', { openvino_device: 'CPU', label_speakers_default: true, audio_retention_hours: 24 })
  await api('POST', '/speech-model/download'); await until('the speech model', 400, async () => (await api('GET', '/speech-model')).present)
  const wav = join(process.env.RUNNER_TEMP, 'talk.wav')
  ps(`Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $v=$s.GetInstalledVoices()|%{$_.VoiceInfo.Name}; $s.SetOutputToWaveFile('${wav}');
    $a=$v|?{$_ -match 'David'}|select -First 1; $b=$v|?{$_ -match 'Zira'}|select -First 1; $x=@(${TALK.map((l) => `'${l}'`).join(',')})
    for($i=0;$i -lt $x.Count;$i++){ $s.SelectVoice($(if($i%2){$b}else{$a})); $s.Volume=$(if($i%2){55}else{100}); $s.Speak($x[$i]); $s.Speak(' ') }; $s.Dispose()`)
  const long = join(process.env.RUNNER_TEMP, 'long.wav')
  console.log(py('-c', "import soundfile as sf,numpy as np,sys; a,r=sf.read(sys.argv[1]); print(len(a)/r); sf.write(sys.argv[2],np.concatenate([a]*4),r)", wav, long).trim())
  let playing; const play = () => { playing = spawn('powershell', ['-NoProfile', '-Command', `$p=New-Object Media.SoundPlayer '${wav}'; $p.PlayLooping(); Start-Sleep 900`], { stdio: 'ignore' }) }
  const press = async () => { await page.locator('#sidebar').getByRole('button', { name: 'New recording', exact: true }).click(); return (await until('the recording', 20, async () => { const s = await api('GET', '/recording/status'); return s.active && s })).meeting_id }
  const stop = async () => { await page.getByRole('region', { name: /Recorder/ }).getByRole('button', { name: /Stop/ }).click(); await sleep(1500) }
  const done = (id) => until('the meeting', 600, async () => { const d = await api('GET', `/meetings/${id}`); return ['done', 'failed'].includes(d.meeting.status) && d })
  let id
  await t('the transcript is written while recording', async () => {
    await page.reload(); await sleep(2500); play(); id = await press(); const t0 = Date.now(); let first, n = 0, worst = 0
    while (Date.now() - t0 < 120_000) { await sleep(2000); const s = (await api('GET', `/meetings/${id}/transcript`)).segments; if (s.length > n) { n = s.length; first ??= Date.now() - t0 } if (n) worst = Math.max(worst, Date.now() - t0 - s.at(-1).end_ms) }
    await shot('live'); console.log('status', JSON.stringify(await api('GET', '/recording/status'))); ok(n > 6, n + ' lines'); return `first line after ${Math.round(first / 1000)} s, ${n} lines, at most ${Math.round(worst / 1000)} s behind`
  })
  await t('after Stop the rest is short, with two people from one microphone, a summary and a title', async () => {
    await stop(); playing.kill(); const t0 = Date.now(); const m = await done(id), took = Math.round((Date.now() - t0) / 1000); const tr = await api('GET', `/meetings/${id}/transcript`)
    for (const x of tr.segments) console.log(`    ${Math.round(x.start_ms / 1000)} ${x.track} ${x.speaker ?? x.speaker_label}: ${x.text}`)
    await go(`#/meetings/${id}`); await sleep(1500); await shot('live-done'); ok(m.meeting.status === 'done', m.meeting.status)
    ok(new Set(tr.segments.filter((x) => x.track === 'mic').map((x) => x.speaker ?? x.speaker_label)).size === 2, 'not two people'); ok(m.meeting.title === 'Bakery opening in Bergen', m.meeting.title); return `${took} s, ${JSON.stringify(m.timings ?? '')}`
  })
  step('Feature by feature'); await t('all of the new parts', async () => { const r = (await tourNew(page, shot, api, { rec: id, long })).filter(([good]) => !good); failures += r.length })
  await t('with Transcribe while recording off, nothing is written before Stop', async () => {
    await go('#/settings/transcription'); const b = page.getByRole('checkbox', { name: /Transcribe while recording/ }); await b.click(); await sleep(800); await go('#/'); play(); const i = await press(); await sleep(50_000)
    ok((await api('GET', `/meetings/${i}/transcript`)).segments.length === 0, 'there are lines'); await shot('live-off'); await stop(); playing.kill(); const m = await done(i); const tr = await api('GET', `/meetings/${i}/transcript`); ok(m.meeting.status === 'done' && tr.segments.length > 2, `${m.meeting.status} ${tr.segments.length}`)
    await go('#/settings/transcription'); await b.click(); await sleep(800)
  })
  step('Quit from the tray during a recording')
  await t('it asks first, and No keeps recording', async () => {
    await go('#/'); play(); id = await press(); await sleep(20_000); await trayQuit(); const text = await until('the question', 20, box); desktop('quit-question'); ps(`${WIN}[W]::Answer(${pid},7)`); await sleep(2500)
    ok((await api('GET', '/recording/status')).active, 'it stopped'); await shot('still-recording'); return text
  })
  await t('Yes saves the recording and ends', async () => {
    const t0 = Date.now(); await trayQuit(); await until('the question', 20, box); ps(`${WIN}[W]::Answer(${pid},6)`); desktop('closing-1'); await sleep(700); desktop('closing-2'); await until('the app to end', 90, () => !appPid()); await sleep(400); desktop('closed'); browser = null; return `${Date.now() - t0} ms`
  })
  await t('after a new start the recording is transcribed with nothing lost', async () => {
    playing.kill(); await start(); const m = await done(id); const tr = await api('GET', `/meetings/${id}/transcript`); await go(`#/meetings/${id}`); await sleep(1200); await shot('after-quit')
    const t0 = tr.segments.map((x) => x.start_ms); ok(m.meeting.status === 'done' && tr.segments.length > 1, `${m.meeting.status} ${tr.segments.length}`); ok(new Set(t0.map((x, i) => x + tr.segments[i].text)).size === t0.length, 'lines twice'); return `${tr.segments.length} lines, ${Math.round(m.meeting.duration_ms / 1000)} s`
  })
}

// An endless stream: read the first second of it.
async function levels() {
  const c = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('connection')); let got = ''
  try {
    const r = await fetch(c.baseUrl + '/recording/levels', { headers: { Authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(1000) })
    for await (const x of r.body) got += Buffer.from(x).toString()
  } catch {}
  return got.split('\n').filter((l) => l.startsWith('data')).slice(-3).join(' ')
}

async function record() {
  // A server does not let apps use the microphone until it is told to.
  ps(`foreach($r in 'HKCU:','HKLM:'){ $k="$r\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone"; foreach($p in $k,"$k\\NonPackaged"){ if(-not(Test-Path $p)){New-Item -Force $p|Out-Null}; Set-ItemProperty $p Value Allow } }`)
  step('Install'); execFileSync(setupIn('new'), ['/S'], { timeout: 600_000 })
  await start()
  await api('PATCH', '/engines/openai', { base_url: 'http://127.0.0.1:8766/v1', model: 'invented' })
  await api('POST', '/setup', { default_engine: 'openai' })
  await api('PATCH', '/settings', { openvino_device: 'CPU', label_speakers_default: true, audio_retention_hours: 24 })
  await page.reload(); await sleep(3000)
  console.log('devices', JSON.stringify(await api('GET', '/settings/devices')).slice(0, 600))
  console.log('speech', JSON.stringify(await api('GET', '/speech/devices')).slice(0, 400))
  const wav = join(process.env.RUNNER_TEMP, 'talk.wav')
  ps(`Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $v=$s.GetInstalledVoices()|%{$_.VoiceInfo.Name}; "$v"; $s.SetOutputToWaveFile('${wav}');
    $a=$v|?{$_ -match 'David'}|select -First 1; $b=$v|?{$_ -match 'Zira'}|select -First 1; if(-not $a){$a=$v[0]}; if(-not $b){$b=$v[-1]}
    $x=@('Good morning. Let us go through the opening of the bakery in Bergen.','Good morning. The second oven comes from the supplier in Voss, and it arrives on Thursday.','That is good. We open on the twelfth of January, and I will call the oven supplier tomorrow.','Then I will order the flour. We need two hundred kilos for the first week.','Agreed. Who prints the menus?','I will do that on Friday, when the prices are ready.')
    for($i=0;$i -lt $x.Count;$i++){ $s.SelectVoice($(if($i%2){$b}else{$a})); $s.Speak($x[$i]) }; $s.Dispose()`)
  console.log('talk.wav', readFileSync(wav).length)
  let playing
  const play = () => { playing = spawn('powershell', ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${wav}').PlaySync()`], { stdio: ['ignore', 'inherit', 'inherit'] }) }
  const recordFor = async (seconds) => { if (!playing) play(); await sleep(seconds * 1000) }
  const stop = async () => { await page.getByRole('region', { name: /Recorder/ }).getByRole('button', { name: /Stop/ }).click(); await sleep(1500) }
  let id
  await t('New recording in the side menu starts a recording', async () => {
    await go('#/'); await shot('side-menu-shown')
    await page.locator('#sidebar').getByRole('button', { name: 'New recording', exact: true }).click()
    await until('the recording', 20, async () => (await api('GET', '/recording/status')).active)
    await recordFor(12); console.log('levels', await levels()); await shot('recording')
    ok(await page.getByRole('button', { name: 'New recording', exact: true }).count() === 0, 'New recording still shows')
    const s = await api('GET', '/recording/status'); id = s.meeting_id
    await recordFor(28); console.log('levels', await levels())
    console.log(JSON.stringify(s)); await stop()
  })
  await t('it is transcribed with the new packages, labelled and summarised', async () => {
    const began = Date.now()
    const m = await until('the meeting', 720, async () => { const d = await api('GET', `/meetings/${id}`); return ['done', 'failed'].includes(d.meeting.status) && d })
    const tr = await api('GET', `/meetings/${id}/transcript`)
    console.log(JSON.stringify(tr).slice(0, 3500)); console.log(JSON.stringify(m).slice(0, 1500))
    await go(`#/meetings/${id}`); await sleep(1500); await shot('processed')
    ok(m.meeting.status === 'done', 'status ' + m.meeting.status)
    ok(/oven/i.test(JSON.stringify(tr)) && /Bergen/i.test(JSON.stringify(tr)), 'the words are not there')
    return `${Math.round((Date.now() - began) / 1000)} s with downloads, title "${m.meeting.title}"`
  })
  await t('an imported audio file is transcribed, labelled and summarised', async () => {
    const m0 = await api('POST', '/meetings/import', { path: wav, label_speakers: true })
    const m = await until('the meeting', 720, async () => { const d = await api('GET', `/meetings/${m0.id}`); return ['done', 'failed'].includes(d.meeting.status) && d })
    const tr = JSON.stringify(await api('GET', `/meetings/${m0.id}/transcript`))
    console.log(tr.slice(0, 3500)); console.log(JSON.stringify(m.timings), m.meeting.labels_state, JSON.stringify(m.meeting.job.error))
    await go(`#/meetings/${m0.id}`); await sleep(1500); await shot('imported')
    ok(m.meeting.status === 'done' && /oven/i.test(tr) && /Bergen/i.test(tr) && m.summary, 'not as spoken')
    return m.meeting.title
  })
  await t('with the side menu hidden, New recording is in the top bar and works', async () => {
    await go('#/')
    const hide = page.getByRole('button', { name: /Hide the side menu|side menu/i }).first(); await hide.click(); await sleep(900); await shot('side-menu-hidden')
    await page.getByRole('button', { name: 'New recording', exact: true }).click()
    await until('the recording', 20, async () => (await api('GET', '/recording/status')).active); await sleep(3000); await shot('recording-hidden-menu'); await stop()
    ok(await page.getByRole('button', { name: 'New recording', exact: true }).count() === 1, 'the button is not back')
  })
  await t('a recording on an almost full disk warns and still records', async () => {
    await until('work to end', 600, async () => (await api('GET', '/events/state')).jobs.length === 0)
    ps(`$f=(Get-PSDrive C).Free; fsutil file createnew C:\\fill.bin ($f-300MB) | Out-Null; (Get-PSDrive C).Free`)
    try {
      await page.getByRole('button', { name: 'New recording', exact: true }).click()
      await until('the recording', 20, async () => (await api('GET', '/recording/status')).active)
      await sleep(1500); desktop('desktop-low-disk')
      await page.getByText(/The disk is almost full\. It had room for/).waitFor(); await shot('low-disk')
      const s = await api('GET', '/recording/status'); await stop(); console.log(s.low_space_min)
    } finally { ps('Remove-Item C:\\fill.bin') }
  })
  await t('Windows got the notification', async () => {
    const dir = join(LOCAL, 'Microsoft', 'Windows', 'Notifications')
    for (const s of ['', '-wal', '-shm']) if (existsSync(join(dir, 'wpndatabase.db' + s))) copyFileSync(join(dir, 'wpndatabase.db' + s), join(process.env.RUNNER_TEMP, 'wpn.db' + s))
    const out = py('-c', 'import sqlite3,sys,re\nfor (p,) in sqlite3.connect(sys.argv[1]).execute("select Payload from Notification where Type=\'toast\'"):\n    print(ascii(re.sub(r"<[^>]+>"," ",(p.decode("utf8","replace") if isinstance(p,bytes) else p))))', join(process.env.RUNNER_TEMP, 'wpn.db'))
    console.log(out); ok(/disk almost full/.test(out), 'not in the list of notifications')
  })
}

// The same recording in 0.2.0 and 0.2, next to a plain read of what Windows plays.
async function sound(which) {
  ps(`foreach($r in 'HKCU:','HKLM:'){ $k="$r\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone"; foreach($p in $k,"$k\\NonPackaged"){ if(-not(Test-Path $p)){New-Item -Force $p|Out-Null}; Set-ItemProperty $p Value Allow } }`)
  step('Install ' + which); execFileSync(setupIn(which), ['/S'], { timeout: 600_000 }); await start()
  const wav = 'C:\\Windows\\Media\\Ring05.wav'
  const loop = spawn('powershell', ['-NoProfile', '-Command', `$p=New-Object Media.SoundPlayer '${wav}'; $p.PlayLooping(); Start-Sleep 60`], { stdio: 'inherit' })
  await sleep(4000)
  const probe = join(process.env.RUNNER_TEMP, 'probe.py')
  writeFileSync(probe, `import array,time
import pyaudiowpatch as pa
p=pa.PyAudio()
print('default output', p.get_default_wasapi_device(d_out=True)['name'])
for d in list(p.get_loopback_device_info_generator()):
    got=[]
    def cb(b,n,t,s): got.append(b); return (None,pa.paContinue)
    try:
        st=p.open(format=pa.paInt16,channels=d['maxInputChannels'],rate=int(d['defaultSampleRate']),input=True,input_device_index=d['index'],stream_callback=cb)
        time.sleep(3); st.close(); a=array.array('h',b''.join(got)); print(d['name'],'samples',len(a),'peak',max(map(abs,a),default=0))
    except Exception as e: print(d['name'],type(e).__name__,e)
`)
  try { console.log(py(probe)) } catch (e) { console.log('probe', e.message) }
  await api('POST', '/recording/start', {}).then((r) => console.log(JSON.stringify(r)))
  for (let i = 0; i < 5; i++) { await sleep(2000); console.log('levels', await levels()) }
  await api('POST', '/recording/stop', {}).catch((e) => console.log(e.message)); loop.kill()
}

const mode = process.argv[2]
try { await (mode === 'update' ? update() : mode === 'setup' ? setup() : mode === 'live' ? live() : mode.startsWith('sound-') ? sound(mode.slice(6)) : record()) }
catch (e) { failures++; console.log('STOPPED ' + e.stack); await shot('stopped').catch(() => {}) }
console.log(`\nWarnings and errors in the app's log:\n` + log().split('\n').filter((l) => /WARN|ERROR|Traceback/.test(l)).slice(-40).join('\n'))
console.log(`\n${failures} failed`)
if (browser) await quit().catch((e) => console.log('quit: ' + e.message))
process.exit(failures ? 1 : 0)
