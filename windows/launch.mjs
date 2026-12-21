// ตัวเปิดบน Windows (karaoke.exe เรียกไฟล์นี้แบบไม่มีหน้าต่างดำ) กดซ้ำได้เหมือน start.sh
// จบด้วยรหัส: 0 สำเร็จ, 2 ไม่พบเบราว์เซอร์, 3 พอร์ตถูกใช้, 4 เซิร์ฟเวอร์ไม่ขึ้น
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORT, ours } from './local.mjs';

const env = process.env;
const url = `http://localhost:${PORT}`;
const app = fileURLToPath(new URL('../', import.meta.url));
const data = path.join(env.LOCALAPPDATA || app, 'Karaoke');
fs.mkdirSync(data, { recursive: true });

function findBrowser() {
  if (env.KARAOKE_BROWSER) return env.KARAOKE_BROWSER;
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
  // Chrome ก่อน ถ้าไม่มีใช้ Edge ที่ติดมากับ Windows
  return ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe']
    .flatMap((exe) => roots.map((root) => path.join(root, exe))).find((file) => fs.existsSync(file));
}
const busy = () => new Promise((resolve) => {
  const s = net.connect(PORT, '127.0.0.1');
  s.on('connect', () => { s.destroy(); resolve(true); });
  s.on('error', () => resolve(false));
});
const started = (child) => new Promise((resolve) => { child.on('spawn', () => resolve(true)); child.on('error', () => resolve(false)); });

const browser = findBrowser();
if (!browser) process.exit(2);
if (!(await ours())) {
  if (await busy()) process.exit(3);
  const log = fs.openSync(path.join(data, 'server.log'), 'w');
  const bundled = path.join(app, '..', 'bin', 'yt-dlp.exe');
  const server = spawn(process.execPath, [path.join(app, 'server.js')], {
    detached: true, windowsHide: true, cwd: data, stdio: ['ignore', log, log],
    env: { ...env, KARAOKE_PORT: String(PORT), ...(env.KARAOKE_YTDLP || !fs.existsSync(bundled) ? {} : { KARAOKE_YTDLP: bundled }) },
  });
  if (!(await started(server))) process.exit(4);
  server.unref();
  let up = false;
  for (let i = 0; i < 75 && !up; i++) { await new Promise((r) => setTimeout(r, 200)); up = await ours(); }
  if (!up) process.exit(4);
}
const child = spawn(browser, [
  `--app=${url}`, `--user-data-dir=${path.join(data, 'browser')}`, '--autoplay-policy=no-user-gesture-required', '--auto-accept-this-tab-capture',
  '--start-fullscreen', '--no-first-run', '--no-default-browser-check',
], { detached: true, stdio: 'ignore' });
if (!(await started(child))) process.exit(2);
child.unref();
process.exit(0);
