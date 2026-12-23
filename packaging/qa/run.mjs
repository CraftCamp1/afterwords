// Temporary, for the 0.2 QA round, only on a throwaway GitHub machine. node run.mjs update|record
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright-core')
const { tour } = require('./ui.cjs')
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
async function start() { spawn(join(appDir(), 'afterwords.exe'), [], { stdio: 'ignore', detached: true }).unref(); await attach() }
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
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'invented' }] }))
    res.end(JSON.stringify({ id: 'x', object: 'chat.completion', model: 'invented', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: SUMMARY } }] }))
  })
}).listen(8766, '127.0.0.1')

async function update() {
  const newSetup = setupIn('new'), oldSetup = setupIn('old')
  step('Install 0.1.2 and give it meetings')
  execFileSync(oldSetup, ['/S'], { timeout: 600_000 })
  mkdirSync('repo', { recursive: true }); writeFileSync('repo/oven.py', 'def oven():\n    return "Bergen"\n')
  execFileSync('git', ['init', '-q', 'repo'])
  console.log(py(join(here, 'seed.py'), DATA).trim(), appVersion())
  await start()
  await api('PATCH', '/engines/openai', { base_url: 'http://127.0.0.1:8766/v1', model: 'invented' })
  await api('POST', '/setup', { default_engine: 'openai' })
  await api('PATCH', '/settings', { show_code_tab: true })
  await t('0.1.2 shows the Code tab with a linked folder', async () => {
    await api('POST', '/code/repos', { path: resolve('repo') }).catch((e) => { console.log(e.message) })
    await sleep(3000); await go('#/meetings/1'); await page.reload(); await sleep(3000); await shot('old-meeting')
    ok(await page.getByRole('tab', { name: /Code/ }).count() === 1, 'no Code tab')
  })
  const before = await api('GET', '/meetings')

  step('Update from inside the app')
  const { version } = { version: '0.2.0' }
  execFileSync('npx', ['tauri', 'signer', 'sign', '-f', resolve('old/key/test.key'), '-p', 'throwaway', '--app-version', version, newSetup], { shell: true, stdio: 'inherit', cwd: resolve('packaging/signer') })
  const signature = readFileSync(`${newSetup}.sig`, 'utf8').trim()
  createServer((req, res) => {
    console.log('    asked for', req.url)
    if (req.url === '/latest.json') return res.end(JSON.stringify({ version, notes: 'QA', pub_date: new Date().toISOString(), platforms: { 'windows-x86_64': { signature, url: 'http://127.0.0.1:8765/setup.exe' } } }))
    res.end(readFileSync(newSetup))
  }).listen(8765, '127.0.0.1')
  await t('an update is offered', async () => {
    await go('#/settings/updates'); await page.getByRole('button', { name: 'Check for updates' }).click()
    await page.getByText('AfterWords 0.2.0 is ready to install. You have 0.1.2.').waitFor({ timeout: 40_000 }); await shot('old-update-offered')
  })
  const oldPid = pid, began = Date.now()
  await t('Restart and update installs 0.2 and opens it again', async () => {
    await page.locator('#updates').getByRole('button', { name: 'Restart and update' }).click()
    await sleep(4000); desktop('desktop-updating')
    await until('0.2.0 to be installed and open', 400, () => { const p = appPid(); return p && p !== oldPid && appVersion() === '0.2.0' })
    const took = Math.round((Date.now() - began) / 1000)
    await attach(); await shot('updated')
    return `${took} s`
  })
  if (appVersion() !== '0.2.0') { execFileSync(newSetup, ['/S'], { timeout: 600_000 }); await start() }
  await t('the meetings are the same after the update', async () => {
    const after = await api('GET', '/meetings')
    ok(JSON.stringify(after.map((m) => [m.id, m.title])) === JSON.stringify(before.map((m) => [m.id, m.title])), 'they differ')
    return String(after.length)
  })
  await t('Code is off, and the folder still linked', async () => {
    ok((await api('GET', '/settings')).code_tab === false, 'on'); return JSON.stringify((await api('GET', '/code/repos')).map((r) => r.name))
  })

  step('Through the app')
  const results = await tour(page, shot)
  failures += results.filter(([good]) => !good).length
  await t('with Code turned on again the tab is back', async () => {
    await api('PATCH', '/settings', { code_tab: true }); await page.reload(); await sleep(2500); await go('#/meetings/1')
    await page.getByRole('tab', { name: /Code/ }).waitFor()
  })

  step('Window sizes')
  for (const [w, h] of [[960, 740], [720, 600]]) await t(`${w}x${h}`, async () => {
    ps(`${WIN}[W]::Size(${pid},${w},${h})`); await sleep(1200); await go('#/meetings/3'); await shot(`size-${w}`)
    const button = page.getByRole('button', { name: 'Transcript', exact: true })
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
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

// The same recording in 0.1.2 and 0.2, next to a plain read of what Windows plays.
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
try { await (mode === 'update' ? update() : mode.startsWith('sound-') ? sound(mode.slice(6)) : record()) }
catch (e) { failures++; console.log('STOPPED ' + e.stack); await shot('stopped').catch(() => {}) }
console.log(`\nWarnings and errors in the app's log:\n` + log().split('\n').filter((l) => /WARN|ERROR|Traceback/.test(l)).slice(-40).join('\n'))
console.log(`\n${failures} failed`)
if (browser) await quit().catch((e) => console.log('quit: ' + e.message))
process.exit(failures ? 1 : 0)
