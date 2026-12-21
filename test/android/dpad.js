// รีโมททีวี คิวอาร์ และปุ่ม Home/ย้อนกลับ (YouTube จริง)
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { openTv, adb, check, done, assert, sleep, waitFor } from './lib.js';

const shot = (name) => decodeURIComponent(new URL(`../screenshots/${name}`, import.meta.url).pathname);
const dimShot = path.join(os.tmpdir(), 'karaoke-dim.png');
let tv = await openTv();
await tv.eval("fetch('/api/tv/saved', { method: 'POST', body: '{}' }).then(() => { location.reload(); })");
await sleep(1500);
await tv.wait('โหมดทีวี', '!!window.karaokeTv && window.karaoke.state.queue.length === 0', 20000);
const body = (name) => tv.eval(`document.body.dataset.${name}`);
const book = (q) => tv.eval(`(async () => { const { items } = await (await fetch('/api/remote/do', { method: 'POST', headers: { 'x-pin': window.pin }, body: JSON.stringify({ type: 'search', q: ${JSON.stringify(q)} }) })).json();
  return (await fetch('/api/remote/do', { method: 'POST', headers: { 'x-pin': window.pin }, body: JSON.stringify({ type: 'book', q: ${JSON.stringify(q)}, id: items[0].id, singer: 'แอน' }) })).json(); })()`);
const pin = await tv.pin();
await tv.eval(`window.pin = ${JSON.stringify(pin)}`);

await check('คิวอาร์บนจออ่านได้ตรงกับที่อยู่จริง', async () => {
  await tv.wait('คิวอาร์', "!!document.querySelector('#join svg')");
  await sleep(500);
  tv.shot(shot('tv-home.png'));
  const read = execFileSync('python3', ['-c', 'import cv2,sys;print(cv2.QRCodeDetector().detectAndDecode(cv2.imread(sys.argv[1]))[0])', shot('tv-home.png')]).toString().trim();
  const url = await tv.eval("document.querySelector('.qr-url').textContent");
  assert.equal(read, `http://${url}/#${pin}`);
  return read;
});
await check('ทิ้งไว้นานจอหรี่ คิวอาร์ยังอ่านได้ กดปุ่มแล้วสว่าง', async () => {
  await tv.eval('window.karaoke.sleepNow()');
  await sleep(3500);
  tv.shot(dimShot);
  assert.match(execFileSync('python3', ['-c', 'import cv2,sys;print(cv2.QRCodeDetector().detectAndDecode(cv2.imread(sys.argv[1]))[0])', dimShot]).toString(), /^http/);
  await tv.press('DPAD_LEFT');
  assert.equal(await body('dim'), 'off');
});
await check('OK ที่หน้าแรก เปิดเพลงรอ และคิวอาร์อยู่มุมจอ', async () => {
  await tv.press('DPAD_CENTER');
  const cur = await tv.playing();
  assert.equal(cur.auto, true);
  await sleep(5000);
  tv.shot(shot('tv-auto.png'));
  assert.equal(await tv.eval("getComputedStyle(document.getElementById('qr-corner')).opacity"), '1');
  return cur.title;
});
await check('เลือกเพลงในคิวด้วย ▼ แล้ว OK เล่นเลย', async () => {
  for (const q of ['แพ้ใจ', 'ซมซาน']) assert.ok(!(await book(q)).error);
  await tv.press('DPAD_DOWN');
  await tv.press('DPAD_DOWN');
  assert.equal(await body('mode'), 'queue');
  tv.shot(shot('tv-queue.png'));
  const want = (await tv.state()).queue[1];
  await tv.press('DPAD_CENTER');
  assert.equal((await tv.playing()).uid, want.uid);
  await sleep(400);
  assert.equal(await tv.eval("getComputedStyle(document.getElementById('qr-corner')).opacity"), '0');
});
await check('OK พัก และ OK เล่นต่อ', async () => {
  await tv.press('ENTER'); // รีโมทบางรุ่นส่งปุ่มนี้แทน OK
  await tv.wait('พัก', 'window.karaoke.player.raw.getPlayerState() === 2');
  await tv.press('MEDIA_PLAY_PAUSE');
  await tv.playing();
});
await check('◀ เปิดคิวอาร์ใหญ่ ย้อนกลับแล้วปิด', async () => {
  await tv.press('DPAD_LEFT');
  assert.equal(await body('qr'), 'on');
  await sleep(300);
  tv.shot(shot('tv-qr.png'));
  await tv.press('BACK');
  assert.equal(await body('qr'), 'off');
});
await check('▶ ครั้งเดียวไม่ข้าม สองครั้งข้าม', async () => {
  const { uid } = (await tv.state()).current;
  await tv.press('DPAD_RIGHT');
  assert.equal((await tv.state()).current.uid, uid);
  await tv.press('DPAD_RIGHT');
  assert.notEqual((await tv.playing()).uid, uid);
});
await check('กดปุ่ม Home เพลงหยุด กลับมาแล้วเล่นต่อได้', async () => {
  await tv.press('HOME');
  await sleep(1500);
  adb('shell', 'am start -W -n app.karaoke.tv/.MainActivity');
  await tv.wait('พักอยู่', 'window.karaoke.player.raw.getPlayerState() === 2');
  await tv.press('DPAD_CENTER');
  await tv.playing();
});
await check('ย้อนกลับสองครั้งปิดแอป เปิดใหม่แล้วเพลงที่ค้างกลับมาอยู่หัวคิว', async () => {
  const { uid } = (await tv.state()).current;
  await sleep(1000);
  await tv.press('BACK');
  assert.equal((await tv.state()).current.uid, uid);
  await tv.press('BACK');
  await waitFor('แอปปิด', () => !adb('shell', 'dumpsys activity activities | grep -E "topResumedActivity|ResumedActivity" || true').toString().includes('karaoke'));
  adb('shell', 'am start -W -n app.karaoke.tv/.MainActivity');
  await sleep(1500);
  tv = await openTv({ restart: false });
  await tv.wait('หน้าแรก', "document.body.dataset.home === 'wait'");
  assert.equal((await tv.state()).queue[0].uid, uid);
  await sleep(1000);
  tv.shot(shot('tv-home-queue.png'));
});
await check('ถอดปลั๊กทันทีหลังจอง คิวยังอยู่', async () => {
  await tv.eval(`window.pin = ${JSON.stringify(pin)}`);
  assert.ok(!(await book('ทะเลใจ')).error);
  await sleep(300);
  const { queue, current } = await tv.state();
  const want = [...(current && !current.auto ? [current] : []), ...queue].map((e) => e.uid);
  adb('shell', 'am force-stop app.karaoke.tv');
  tv = await openTv();
  await sleep(500);
  assert.deepEqual((await tv.state()).queue.map((e) => e.uid), want);
  return `${want.length} เพลง`;
});
done();
