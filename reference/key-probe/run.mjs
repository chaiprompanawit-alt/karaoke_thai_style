// ทดลองปรับคีย์: จับเสียงของหน้าโปรแกรม แปลง แล้ววัดเสียงที่ออกลำโพงจริงด้วย parec
// ใช้: PULSE_SERVER=... node run.mjs <ซิงก์.monitor>  ต้องใช้ระบบเสียงจำลอง ไม่งั้นมีเสียงออกลำโพง
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { connect, waitFor, sleep } from '../../test/e2e/lib.js';

const SINK = process.argv[2] || 'probe.monitor';
const RATE = 48000;
const worklet = fs.readFileSync(new URL('../../extension/key-worklet.js', import.meta.url));
// iframe คนละโดเมนแทนเครื่องเล่น YouTube ปล่อยเสียง 440 Hz
const frame = `<script>const c=new AudioContext(),o=c.createOscillator(),g=c.createGain();o.frequency.value=440;g.gain.value=.5;o.connect(g).connect(c.destination);o.start();onmessage=e=>{g.gain.value=e.data}</script>`;
const page = `<!doctype html><title>probe</title><input id=q autofocus><iframe allow="autoplay" src="http://127.0.0.1:8899/frame"></iframe><script>
let stream,ctx,node,gain,pop;
async function start({audio,where,semis,boost}){
  stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio,preferCurrentTab:true,selfBrowserSurface:'include'});
  let w=window; if(where==='popup'){pop=window.open('about:blank','','width=200,height=100');w=pop}
  ctx=new w.AudioContext({latencyHint:'interactive'}); 
  await ctx.audioWorklet.addModule(location.origin+'/key-worklet.js');
  node=new w.AudioWorkletNode(ctx,'key-shift',{outputChannelCount:[2]});node.port.postMessage(semis);
  gain=ctx.createGain();gain.gain.value=boost||1;
  ctx.createMediaStreamSource(new w.MediaStream(stream.getAudioTracks())).connect(node).connect(gain).connect(ctx.destination);
  await ctx.resume();
  return {settings:stream.getAudioTracks()[0].getSettings(),state:ctx.state,out:ctx.outputLatency,base:ctx.baseLatency};
}
</script>`;
const server = http.createServer((req, res) => {
  const js = req.url === '/key-worklet.js';
  res.writeHead(200, { 'content-type': js ? 'text/javascript' : 'text/html', 'access-control-allow-origin': '*' });
  res.end(js ? worklet : req.url === '/frame' ? frame : page);
}).listen(8899, '127.0.0.1');

const record = (ms) => new Promise((done) => {
  const p = spawn('parec', ['-d', SINK, '--format=float32le', `--rate=${RATE}`, '--channels=1', '--latency-msec=20']);
  const parts = [];
  p.stdout.on('data', (d) => parts.push(d));
  setTimeout(() => p.kill(), ms);
  p.on('close', () => { const b = Buffer.concat(parts); done(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)))); });
});
function level(x, hz) { // dB เทียบเต็มสเกล ใช้ช่วงครึ่งวินาทีท้าย
  x = x.subarray(-RATE / 2);
  const k = 2 * Math.cos((2 * Math.PI * hz) / RATE);
  let a = 0, b = 0;
  for (const v of x) [a, b] = [v + k * a - b, a];
  return Math.round(10 * Math.log10((a * a + b * b - k * a * b) / (x.length / 2) ** 2 + 1e-12));
}
const report = (x) => ({ 'เดิม 440': level(x, 440), '+2 494': level(x, 493.88), 'วน 554': level(x, 554.37), 'วน 622': level(x, 622.25) });

const base = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
const CASES = {
  'เล่นจากหน้าเดิม ปิดเสียงเดิม': { audio: { ...base, suppressLocalAudioPlayback: true }, where: 'same', semis: 2 },
  'เล่นจากหน้าเดิม ปิดเสียงเดิม + restrictOwnAudio': { audio: { ...base, suppressLocalAudioPlayback: true, restrictOwnAudio: true }, where: 'same', semis: 2 },
  'เล่นจากหน้าต่างเล็ก ปิดเสียงเดิม': { audio: { ...base, suppressLocalAudioPlayback: true }, where: 'popup', semis: 2 },
  'หน้าเดิม ลดเสียงคลิปเหลือ 1% + restrictOwnAudio': { audio: { ...base, restrictOwnAudio: true }, where: 'same', semis: 2, boost: 20, quiet: 0.01 },
};
for (const [name, opt] of Object.entries(CASES)) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'key-probe-'));
  const chrome = spawn('google-chrome', ['--app=http://localhost:8899/', `--user-data-dir=${profile}`, '--autoplay-policy=no-user-gesture-required', '--auto-accept-this-tab-capture',
    '--no-first-run', '--ozone-platform=headless', '--window-size=900,600', '--remote-debugging-port=9899'], { stdio: 'ignore' });
  const closed = new Promise((r) => chrome.on('exit', r));
  try {
    const t = await waitFor('หน้า', async () => (await (await fetch('http://127.0.0.1:9899/json')).json()).find((x) => x.type === 'page'));
    const send = await connect(t.webSocketDebuggerUrl);
    const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
    await sleep(2500);
    console.log(`\n${name}\n  ก่อน`, JSON.stringify(report(await record(1500))));
    const info = await run(`start(${JSON.stringify(opt)})`);
    if (opt.quiet) await run(`document.querySelector('iframe').contentWindow.postMessage(${opt.quiet}, '*')`);
    await sleep(2500);
    console.log('  หลัง', JSON.stringify(report(await record(1500))), JSON.stringify(info), 'โฟกัส', await run('document.hasFocus()'));
  } catch (e) { console.log(`\n${name}: ${e.message}`); }
  chrome.kill();
  await closed;
  await sleep(500);
  fs.rmSync(profile, { recursive: true, force: true });
}
server.close();
process.exit(0);
