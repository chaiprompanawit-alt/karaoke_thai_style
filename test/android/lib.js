// คุมทีวีจำลอง (หรือทีวีจริงที่ต่อ adb) กับมือถือจำลองใน Chrome ต้องลง APK แบบ debug ไว้ก่อน
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect, sleep, waitFor } from '../e2e/lib.js';

export { check, done, assert, sleep, waitFor } from '../e2e/lib.js';
export const ADB = process.env.ADB || path.join(os.homedir(), 'Android/Sdk/platform-tools/adb');
export const adb = (...args) => execFileSync(ADB, args, { timeout: 20000, maxBuffer: 64 << 20 });
const shell = (cmd) => adb('shell', cmd).toString().trim();
const WEB = 18787;
const TOOLS = 19222;
const PHONE = 19333;
export const PHONE_URL = `http://localhost:${WEB}/remote.html`;

function driver(send) {
  const page = {
    send,
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    wait: (what, expression, timeout) => waitFor(what, () => page.eval(expression), timeout),
  };
  return page;
}
const page = async (port, timeout = 20000) => waitFor('หน้าเว็บ', async () => {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  return list.find((t) => t.type === 'page' && /localhost/.test(t.url));
}, timeout);

export async function openTv({ restart = true } = {}) {
  if (restart) { shell('am force-stop app.karaoke.tv'); shell('am start -W -n app.karaoke.tv/.MainActivity'); }
  const pid = shell('pidof app.karaoke.tv');
  adb('forward', `tcp:${WEB}`, 'tcp:8787');
  await waitFor('WebView', () => shell('cat /proc/net/unix').includes(`webview_devtools_remote_${pid}`));
  adb('forward', `tcp:${TOOLS}`, `localabstract:webview_devtools_remote_${pid}`);
  const contexts = [];
  const tv = driver(await connect((await page(TOOLS)).webSocketDebuggerUrl, (m) => { if (m.method === 'Runtime.executionContextCreated') contexts.push(m.params.context); }));
  tv.contexts = async () => { contexts.length = 0; await tv.send('Runtime.disable'); await tv.send('Runtime.enable'); return contexts; };
  await tv.wait('โหมดทีวี', '!!window.karaokeTv', 20000);
  return Object.assign(tv, {
    press: async (key) => { shell(`input keyevent ${key}`); await sleep(250); },
    shot: (file) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, adb('exec-out', 'screencap', '-p')); },
    pin: () => tv.eval("fetch('/api/tv/info').then((r) => r.json()).then((d) => d.pin)"),
    playing: (timeout = 40000) => tv.wait('เพลงเล่น', `(() => { const k = window.karaoke, p = k.player?.raw; const c = k.state.current;
      return c && p?.getPlayerState?.() === 1 && p.getVideoData().video_id === c.id ? { ...c } : false; })()`, timeout),
    state: () => tv.eval('window.karaoke.state'),
    // แอบฟังเสียงที่กรอบ YouTube ส่งออกลำโพง
    async listen() {
      tv.frame = (await tv.contexts()).find((c) => c.origin === 'https://www.youtube.com')?.id;
      await tv.inFrame(`(() => { if (window.__tap) return; const connect = AudioNode.prototype.connect;
        AudioNode.prototype.connect = function (to, ...rest) { if (to instanceof AudioDestinationNode) { window.__tap = to.context.createAnalyser(); connect.call(this, window.__tap); } return connect.call(this, to, ...rest); }; })()`);
    },
    loudness: () => tv.inFrame(`(async () => { let top = 0; const d = new Float32Array(2048); for (let i = 0; i < 20; i++) { window.__tap.getFloatTimeDomainData(d); top = Math.max(top, Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length)); await new Promise((r) => setTimeout(r, 100)); } return top; })()`),
    async inFrame(expression) {
      const r = await tv.send('Runtime.evaluate', { expression, contextId: tv.frame, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
  });
}

export async function openPhone(url) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-phone-'));
  const child = spawn('google-chrome', ['--headless=new', `--user-data-dir=${profile}`, `--remote-debugging-port=${PHONE}`, '--no-first-run', 'http://localhost:1/'], { stdio: 'ignore' });
  process.on('exit', () => { child.kill('SIGKILL'); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const target = await waitFor('Chrome มือถือ', async () => (await (await fetch(`http://127.0.0.1:${PHONE}/json`)).json()).find((t) => t.type === 'page'));
  const send = await connect(target.webSocketDebuggerUrl);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Page.navigate', { url });
  const phone = driver(send);
  await phone.wait('หน้ารีโมท', "location.port === '18787' && document.readyState === 'complete'");
  return Object.assign(phone, {
    // แตะจริงที่ตำแหน่งของปุ่ม ปุ่มที่โดนบังจะกดไม่ติดเหมือนของจริง
    async tap(find) {
      const at = await phone.wait(`ปุ่ม ${find}`, `(() => { const n = ${find}; if (!n || n.disabled) return false; n.scrollIntoView({ block: 'center' }); const r = n.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : false; })()`);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(150);
    },
    type: async (text) => { await send('Input.insertText', { text }); await sleep(50); },
    async shot(file) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
  });
}
