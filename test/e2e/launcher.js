// start.sh: กดซ้ำได้ พอร์ตชนต้องบอกโดยไม่ปิดโปรแกรมอื่น โฟลเดอร์ชื่อไทย และเปิดจากไอคอนที่ไม่มี PATH ของ nvm
import { spawnSync, execFile } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import { launch, check, done, assert, waitFor, serverPid, root } from './lib.js';

const dir = decodeURIComponent(root.pathname);

await check('กดซ้ำ: ใช้เซิร์ฟเวอร์ตัวเดิม หน้าต่างที่สองขึ้นข้อความและกด Enter ปิดได้', async () => {
  const app = await launch({ port: 8808, headful: true, env: { PATH: '/usr/bin:/bin' } });
  try {
    const pid = serverPid(8808);
    await app.playing();
    const pages = async () => (await (await fetch('http://127.0.0.1:9808/json')).json()).filter((t) => t.type === 'page' && t.url.includes(':8808'));
    const firstId = (await (await fetch('http://127.0.0.1:9808/json')).json()).find((t) => t.type === 'page' && t.url.includes(':8808')).id;
    const again = spawnSync(`${dir}start.sh`, [], { timeout: 20000, env: { ...process.env, KARAOKE_PORT: '8808', KARAOKE_PROFILE: app.profile, KARAOKE_WINDOW: '', KARAOKE_CHROME_FLAGS: '--mute-audio --window-size=900,600' } });
    assert.equal(serverPid(8808), pid);
    const second = await waitFor('หน้าต่างที่สอง', async () => (await pages()).find((t) => t.id !== firstId), 10000);
    const ws = new WebSocket(second.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    let id = 0;
    const send = (method, params) => new Promise((r) => { const mine = ++id; ws.addEventListener('message', function h(m) { const d = JSON.parse(m.data); if (d.id === mine) { ws.removeEventListener('message', h); r(d.result); } }); ws.send(JSON.stringify({ id: mine, method, params })); });
    await waitFor('ข้อความ', async () => (await send('Runtime.evaluate', { returnByValue: true, expression: "document.getElementById('blocked')?.textContent" }))?.result.value?.includes('กด Enter'), 10000);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    await waitFor('หน้าต่างที่สองปิด', async () => (await pages()).length === 1, 8000);
    return `เซิร์ฟเวอร์ pid ${pid} ตัวเดิม (start.sh ครั้งสองจบด้วยรหัส ${again.status})`;
  } finally { await app.close(); }
});

await check('พอร์ตถูกโปรแกรมอื่นใช้: บอกและไม่ปิดโปรแกรมนั้น', async () => {
  const other = http.createServer((q, r) => r.end('other'));
  await new Promise((r) => other.listen(8811, '127.0.0.1', r));
  // ต้องเรียกแบบ async เพราะเซิร์ฟเวอร์หลอกอยู่ในโปรเซสเดียวกัน
  const out = await new Promise((resolve) => execFile(`${dir}start.sh`, [], { env: { ...process.env, KARAOKE_PORT: '8811' }, timeout: 20000 }, (e, so, se) => resolve({ code: e?.code, se })));
  assert.equal(out.code, 1);
  assert.ok(out.se.includes('โปรแกรมอื่นใช้อยู่'), out.se);
  assert.equal(await (await fetch('http://127.0.0.1:8811')).text(), 'other');
  other.close();
  return out.se.trim();
});

await check('ไฟล์ karaoke.desktop ชี้ไป start.sh จริง', async () => {
  const exec = fs.readFileSync(`${dir}karaoke.desktop`, 'utf8').match(/^Exec="(.*)"$/m)[1];
  assert.equal(exec, `${dir}start.sh`);
  assert.ok(fs.statSync(exec).mode & 0o100);
  const v = spawnSync('desktop-file-validate', [`${dir}karaoke.desktop`], { encoding: 'utf8' });
  if (v.error) return 'ไม่มี desktop-file-validate';
  assert.equal(v.status, 0, v.stdout);
});
done();
