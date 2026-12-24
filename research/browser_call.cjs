// A pretend call in a real browser: two ends of a WebRTC connection on one page, with the real microphone.
const http = require('http');
const { spawn } = require('child_process');
const pw = require(process.env.PW || 'playwright');
const [, , which = 'chromium', watcher, ...watcherArgs] = process.argv;
const page_html = `<title>Pretend call</title><script>
let track, sender, near, far, out;
async function join(mic) {
  near = new RTCPeerConnection(); far = new RTCPeerConnection();
  near.onicecandidate = e => e.candidate && far.addIceCandidate(e.candidate);
  far.onicecandidate = e => e.candidate && near.addIceCandidate(e.candidate);
  near.ontrack = e => { out = new Audio(); out.srcObject = new MediaStream([e.track]); out.play(); };
  // The other side: a tone.
  const ctx = new AudioContext(), tone = ctx.createOscillator(), send = ctx.createMediaStreamDestination();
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
function leave() { track && track.stop(); near.close(); far.close(); out && (out.srcObject = null); sender = track = null; }
</script>`;
const say = text => console.log(new Date().toTimeString().slice(0, 8), '==', text);
const wait = s => new Promise(r => setTimeout(r, s * 1000));
(async () => {
  const server = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page_html); }).listen(8123);
  const args = ['--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
  const options = which === 'firefox'
    ? { headless: false, firefoxUserPrefs: { 'media.navigator.permission.disabled': true, 'media.navigator.streams.fake': false, 'media.autoplay.default': 0 } }
    : { headless: false, args, channel: which === 'chromium' ? undefined : which };
  const watch = watcher ? spawn(watcher, watcherArgs, { stdio: 'inherit' }) : null;
  await wait(2);
  const browser = await pw[which === 'firefox' ? 'firefox' : 'chromium'].launch(options);
  const page = await browser.newPage();
  await page.goto('http://localhost:8123/');
  const steps = [
    ['page is open, no call', () => page.evaluate(() => navigator.mediaDevices.enumerateDevices().then(d => d.map(x => x.kind).join()))],
    ['join the call with the microphone on', () => page.evaluate(() => join(true))],
    ['mute, the page keeps the microphone', () => page.evaluate(() => mute(true))],
    ['unmute', () => page.evaluate(() => mute(false))],
    ['mute, the page lets go of the microphone', () => page.evaluate(() => muteAndRelease())],
    ['unmute', () => page.evaluate(() => unmuteNew())],
    ['leave the call', () => page.evaluate(() => leave())],
    ['join only to listen', () => page.evaluate(() => join(false))],
    ['leave the call', () => page.evaluate(() => leave())],
  ];
  for (const [text, act] of steps) { say(text); const r = await act(); if (r) console.log('   ', r); await wait(+process.env.STEP || 4); }
  await browser.close(); say('browser closed'); await wait(3);
  watch && watch.kill(); server.close();
})().catch(e => { console.error('FAILED', e.message.slice(0, 600)); process.exit(1); });
