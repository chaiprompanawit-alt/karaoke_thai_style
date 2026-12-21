// ตัวช่วยเทสต์จริง: เปิดโปรแกรมผ่าน start.sh ด้วยโปรไฟล์ชั่วคราวแล้วคุมผ่าน CDP
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

export const root = new URL('../../', import.meta.url);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const START = decodeURIComponent(new URL('start.sh', root).pathname);

export async function waitFor(what, fn, timeoutMs = 20000, every = 200) {
  const until = Date.now() + timeoutMs;
  let last;
  while (Date.now() < until) {
    try { last = await fn(); } catch (e) { last = e.message; }
    if (last && typeof last !== 'string') return last;
    await sleep(every);
  }
  throw new Error(`รอไม่สำเร็จ: ${what} (ค่าล่าสุด ${JSON.stringify(last)})`);
}

export function serverPid(port) {
  const out = execFileSync('ss', ['-ltnpH', `sport = :${port}`]).toString();
  return Number(out.match(/pid=(\d+)/)?.[1]) || null;
}
export function stopServer(port) {
  const pid = serverPid(port);
  if (pid) process.kill(pid);
}

export async function connect(wsUrl, onEvent) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    const w = waiting.get(msg.id);
    if (!w) return onEvent?.(msg);
    waiting.delete(msg.id);
    msg.error ? w.rej(new Error(msg.error.message)) : w.res(msg.result);
  };
  ws.onclose = () => { for (const w of waiting.values()) w.rej(new Error('closed')); };
  return (method, params = {}) => new Promise((res, rej) => {
    waiting.set(++id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

// Chrome ตัวเต็มแต่ไม่ขึ้นหน้าต่างบนจอ จะได้ไม่เด้งรบกวนคนใช้เครื่อง
const HIDDEN = ' --ozone-platform=headless';

// ชุดที่ซ่อนหน้าต่างไม่ได้: YouTube ตัดคลิปกลางทาง หรือไม่มีเสียงให้จับ
export function needsWindow() {
  if (process.env.KARAOKE_TEST_WINDOW) return;
  console.log('ข้าม  ชุดนี้ต้องขึ้นหน้าต่างบนจอ รันด้วย KARAOKE_TEST_WINDOW=1');
  process.exit(0);
}

const KEYS = {
  Enter: ['Enter', 13, '\r'], Escape: ['Escape', 27], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39],
  Delete: ['Delete', 46], Home: ['Home', 36], F1: ['F1', 112], F2: ['F2', 113], F3: ['F3', 114], F5: ['F5', 116], F6: ['F6', 117], F7: ['F7', 118], F8: ['F8', 119], F9: ['F9', 120],
  Minus: ['-', 189, '-'], Equal: ['=', 187, '='], NumpadAdd: ['+', 107, '+'], NumpadSubtract: ['-', 109, '-'],
};

export async function launch({ port, env = {}, profile, flags = '', headful = false, mute = true, home = false }) {
  const debugPort = port + 1000;
  const own = !profile;
  profile ||= fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-test-'));
  const serverWasUp = !!serverPid(port);
  const child = spawn(START, [], {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      ...process.env, ...env, KARAOKE_PORT: String(port), KARAOKE_PROFILE: profile,
      KARAOKE_CHROME_FLAGS: `${headful ? `--window-size=900,600${process.env.KARAOKE_TEST_WINDOW ? '' : HIDDEN}` : '--headless=new --window-size=1920,1080'}${mute ? ' --mute-audio' : ''} --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --remote-debugging-port=${debugPort} ${flags}`,
      ...(headful ? { KARAOKE_WINDOW: '' } : {}),
    },
  });
  // ถูกสั่งหยุดกลางทาง ต้องไม่ทิ้ง Chrome กับเซิร์ฟเวอร์ค้างไว้
  const cleanUp = () => { child.kill(); if (!serverWasUp) stopServer(port); };
  child.on('exit', () => process.off('exit', cleanUp));
  process.on('exit', cleanUp);
  let stderr = '';
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  const exited = new Promise((r) => child.on('exit', r));
  const target = await waitFor('หน้าเว็บของ Chrome', async () => {
    const list = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
    return list.find((t) => t.type === 'page' && t.url.startsWith(`http://localhost:${port}`));
  }, 30000).catch((e) => { child.kill(); throw new Error(`${e.message}\n${stderr}`); });
  const send = await connect(target.webSocketDebuggerUrl);

  const app = {
    profile, child, send,
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    wait(what, expression, timeout) { return waitFor(what, () => app.eval(expression), timeout); },
    async key(code, { shift = false, ctrl = false } = {}) {
      const [key, vk, text] = KEYS[code];
      const base = { key, code, windowsVirtualKeyCode: vk, modifiers: (shift ? 8 : 0) + (ctrl ? 2 : 0) };
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? { text } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      await sleep(80);
    },
    async type(text) { await send('Input.insertText', { text }); await sleep(50); },
    async click(x, y) {
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    },
    // เปิดโปรแกรมแล้วจะรอที่หน้า Home กด F5 เพื่อเริ่มเพลงเหมือนก่อนมีหน้านี้
    async leaveHome() {
      await app.wait('หน้า Home', "document.body.dataset.home === 'wait'");
      await app.key('F5');
    },
    async size(width, height) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(400);
    },
    async shot(file) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    },
    playing: (timeout = 30000) => app.wait('เพลงเล่น', `(() => { const k = window.karaoke; const p = k?.player?.raw;
      return k?.state.current && p?.getPlayerState?.() === 1 && p.getVideoData().video_id === k.state.current.id ? { id: k.state.current.id, title: k.state.current.title, auto: k.state.current.auto } : false; })()`, timeout),
    state: () => app.eval('window.karaoke.state'),
    text: (id) => app.eval(`document.getElementById(${JSON.stringify(id)}).textContent`),
    // ข้ามไปเกือบจบคลิป แล้วรอให้เปลี่ยนเพลง
    async finishSong() {
      const before = (await app.state()).current.uid;
      await app.playing();
      await app.eval('(() => { const p = window.karaoke.player.raw; p.seekTo(p.getDuration() - 2, true); })()');
      await app.wait('เพลงเปลี่ยน', `window.karaoke.state.current && window.karaoke.state.current.uid !== ${before}`, 30000);
    },
    async book(name, { shift = false } = {}) {
      await app.type(name);
      await app.key('Enter', { shift });
    },
    async close({ keepProfile = false, keepServer = false } = {}) {
      // ปิดแบบปกติ localStorage จะได้ลงดิสก์
      const browser = await connect((await (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).json()).webSocketDebuggerUrl);
      browser('Browser.close').catch(() => {});
      const timer = setTimeout(() => child.kill(), 8000);
      await exited;
      clearTimeout(timer);
      if (!keepServer && !serverWasUp) stopServer(port);
      if (own && !keepProfile) { await sleep(300); fs.rmSync(profile, { recursive: true, force: true }); }
    },
  };
  await send('Runtime.enable');
  await app.wait('สคริปต์หน้าเว็บ', '!!window.karaoke', 15000);
  if (!home) await app.leaveHome();
  return app;
}

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => process.exit(1));

let failed = 0;
export async function check(name, fn) {
  const t = Date.now();
  try {
    const note = await fn();
    console.log(`ผ่าน  ${name}${note ? ` — ${note}` : ''} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  } catch (e) {
    failed += 1;
    console.log(`ตก    ${name}: ${e.message}`);
  }
}
export function done() {
  console.log(failed ? `ไม่ผ่าน ${failed} ข้อ` : 'ผ่านครบ');
  process.exit(failed ? 1 : 0);
}
export { assert };
