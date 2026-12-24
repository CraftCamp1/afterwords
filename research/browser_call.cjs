// A pretend call in a real browser: two ends of a WebRTC connection on one page, with the real microphone.
const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const pw = require('playwright');
const [, , which = 'chromium', watcher, ...watcherArgs] = process.argv;
const page_html = `<title>Pretend call</title><script>
let track, sender, near, far, out, ctx;
async function join(mic) {
  near = new RTCPeerConnection(); far = new RTCPeerConnection();
  near.onicecandidate = e => e.candidate && far.addIceCandidate(e.candidate);
  far.onicecandidate = e => e.candidate && near.addIceCandidate(e.candidate);
  near.ontrack = e => { out = new Audio(); out.srcObject = new MediaStream([e.track]); out.play(); };
  // The other side: a tone.
  ctx = new AudioContext(); const tone = ctx.createOscillator(), send = ctx.createMediaStreamDestination();
  tone.connect(send); tone.start(); far.addTrack(send.stream.getTracks()[0], send.stream);
  if (mic) await unmuteNew(); else near.addTransceiver('audio', { direction: 'recvonly' });
  await near.setLocalDescription(); await far.setRemoteDescription(near.localDescription);
  await far.setLocalDescription(); await near.setRemoteDescription(far.localDescription);
}
async function unmuteNew() {
  const s = await navigator.mediaDevices.getUserMedia({ audio: true });
  track = s.getTracks()[0];
  if (sender) await sender.replaceTrack(track); else sender = near.addTrack(track, s);
}
const mute = on => { track.enabled = !on; };
async function muteAndRelease() { track.stop(); await sender.replaceTrack(null); }
// For a browser that is started without remote control: the page goes through the steps itself.
async function alone(steps, pause) {
  for (const [text, what] of steps) {
    await fetch('/say', { method: 'POST', body: text });
    try { const r = await eval(what); if (r) await fetch('/say', { method: 'POST', body: '  ' + r }); }
    catch (e) { await fetch('/say', { method: 'POST', body: 'FAILED ' + e }); }
    await new Promise(r => setTimeout(r, pause));
  }
  await fetch('/done', { method: 'POST' });
}
function leave() { track && track.stop(); near.close(); far.close(); ctx.close(); out && (out.srcObject = null); sender = track = null; }
</script>`;
const say = text => console.log(new Date().toTimeString().slice(0, 8), '==', text);
const wait = s => new Promise(r => setTimeout(r, s * 1000));
const steps = [
  ['page is open, no call', 'navigator.mediaDevices.enumerateDevices().then(d => d.map(x => x.kind).join())'],
  ['join the call with the microphone on', 'join(true).then(() => "microphone: " + track.label)'],
  ['mute, the page keeps the microphone', 'mute(true)'],
  ['unmute', 'mute(false)'],
  ['mute, the page lets go of the microphone', 'muteAndRelease()'],
  ['unmute', 'unmuteNew()'],
  ['leave the call', 'leave()'],
  ['join only to listen', 'join(false)'],
  ['leave the call', 'leave()'],
];
const pause = (+process.env.STEP || 4) * 1000, port = +process.env.PORT || 8123, address = `http://localhost:${port}/`;
(async () => {
  let finished; const done = new Promise(r => { finished = r; });
  const server = http.createServer((q, r) => {
    if (q.url === '/say') { let text = ''; q.on('data', d => { text += d; }).on('end', () => { say(text); r.end(); }); return; }
    if (q.url === '/done') { r.end(); finished(); return; }
    r.setHeader('content-type', 'text/html');
    r.end(page_html + (q.url === '/alone' ? `<script>alone(${JSON.stringify(steps)}, ${pause})</script>` : ''));
  }).listen(port);
  const watch = watcher ? spawn(watcher, watcherArgs, { stdio: 'inherit' }) : null;
  await wait(2);
  if (which.toLowerCase().includes('firefox')) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-'));
    fs.writeFileSync(path.join(profile, 'user.js'), `user_pref('media.navigator.permission.disabled', true);
user_pref('media.autoplay.default', 0); user_pref('browser.shell.checkDefaultBrowser', false);
user_pref('browser.aboutwelcome.enabled', false); user_pref('datareporting.policy.dataSubmissionEnabled', false);`);
    const firefox = spawn(which, ['-no-remote', '-profile', profile, address + 'alone'], { stdio: 'ignore' });
    await done;
    firefox.kill();
  } else {
    const browser = await pw.chromium.launch({
      headless: false, channel: which === 'chromium' ? undefined : which,
      args: ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    });
    const page = await browser.newPage();
    await page.goto(address);
    for (const [text, act] of steps) { say(text); const r = await page.evaluate(act); if (r) console.log('   ', r); await wait(pause / 1000); }
    await browser.close();
  }
  say('browser closed'); await wait(3);
  if (watch) watch.kill(); server.close(); setTimeout(() => process.exit(), 500);
})().catch(e => { console.error('FAILED', e.message.slice(0, 600)); process.exit(1); });
