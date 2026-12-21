// มือถือสั่ง ทีวีทำตาม (YouTube จริง)
import { openTv, openPhone, PHONE_URL, check, done, assert, sleep } from './lib.js';

const SHOTS = new URL('../screenshots/', import.meta.url).pathname;
const shot = (name) => decodeURIComponent(SHOTS) + name;
const tv = await openTv();
// เริ่มจากคิวว่าง
await tv.eval("fetch('/api/tv/saved', { method: 'POST', body: '{}' }).then(() => { location.reload(); })");
await sleep(1500);
await tv.wait('โหมดทีวี', '!!window.karaokeTv && window.karaoke.state.queue.length === 0', 20000);
const pin = await tv.pin();
const phone = await openPhone(PHONE_URL);
const byText = (t, root = 'document') => `[...${root}.querySelectorAll('button')].find((b) => b.textContent === ${JSON.stringify(t)} && b.offsetParent)`;

await check('ไม่มีรหัสเข้าไม่ได้ ใส่รหัสผิดถูกปฏิเสธ', async () => {
  await phone.wait('ช่องรหัส', "!document.getElementById('gate').hidden");
  await phone.shot(shot('phone-pin.png'));
  await phone.eval("document.getElementById('pin').focus()");
  await phone.type(pin === '0000' ? '1111' : '0000');
  await phone.tap("document.querySelector('#gate button')");
  await phone.wait('ข้อความรหัสผิด', "document.getElementById('gate-msg').textContent.includes('รหัสไม่ถูก')");
});
await check('ใส่รหัสถูกแล้วเข้าได้ และเห็นสภาพทีวี', async () => {
  await phone.eval("document.getElementById('pin').focus()");
  await phone.type(pin);
  await phone.tap("document.querySelector('#gate button')");
  await phone.wait('ทีวีพร้อม', "document.getElementById('gate').hidden && document.getElementById('now-state').textContent === 'ทีวีพร้อมแล้ว'");
});
await check('ค้น ใส่ชื่อคนร้อง แล้วจอง เพลงขึ้นทีวี', async () => {
  await phone.eval("document.getElementById('singer').focus()");
  await phone.type('ต้น');
  await phone.eval("document.getElementById('q').focus()");
  await phone.type('ทะเลใจ');
  await phone.wait('ผลค้น', "document.querySelectorAll('#songs .go').length > 3");
  await sleep(1500);
  await phone.shot(shot('phone-search.png'));
  const title = await phone.eval("document.querySelector('#songs .title').textContent");
  await phone.tap("document.querySelector('#songs .go')");
  const cur = await tv.playing();
  assert.equal(cur.title, title);
  assert.equal(cur.singer, 'ต้น');
  await phone.wait('มือถือรู้ว่าเล่นอยู่', "document.getElementById('now-state').textContent === 'ต้น กำลังร้อง'");
  return title;
});
await check('จองเพิ่มสองเพลง ย้ายลำดับ', async () => {
  for (const q of ['ซมซาน', 'คุกกี้เสี่ยงทาย']) {
    await phone.eval("(() => { const q = document.getElementById('q'); q.value = ''; q.focus(); })()");
    await phone.type(q);
    await phone.wait(`ผลค้น ${q}`, `document.querySelector('#songs .title')?.textContent.includes(${JSON.stringify(q)})`);
    await phone.tap("document.querySelector('#songs .go')");
    await phone.wait('จองแล้ว', "!!document.querySelector('#songs .done')");
  }
  const before = (await tv.state()).queue.map((e) => e.uid);
  assert.equal(before.length, 2);
  await phone.tap("document.querySelector('[data-go=queue]')");
  await phone.tap("document.querySelectorAll('#queue-list .row')[1]");
  await phone.shot(shot('phone-queue.png'));
  await phone.tap(byText('เลื่อนขึ้น'));
  await tv.wait('ลำดับสลับ', `window.karaoke.state.queue[0].uid === ${before[1]}`);
});
await check('พักและเล่นต่อ', async () => {
  await phone.tap("document.querySelector('[data-go=control]')");
  await phone.tap("document.getElementById('pause')");
  await tv.wait('หยุด', 'window.karaoke.player.raw.getPlayerState() === 2');
  await phone.wait('ปุ่มเปลี่ยน', "document.getElementById('pause').textContent.trim() === 'เล่นต่อ'");
  await phone.tap("document.getElementById('pause')");
  await tv.playing();
});
await check('ปรับเสียงเพลง', async () => {
  await phone.eval("(() => { const v = document.getElementById('volume'); v.value = 40; v.dispatchEvent(new Event('input')); })()");
  await tv.wait('เสียง 40', 'window.karaoke.player.raw.getVolume() === 40');
  await phone.eval("(() => { const v = document.getElementById('volume'); v.value = 100; v.dispatchEvent(new Event('input')); })()");
  await tv.wait('เสียง 100', 'window.karaoke.player.raw.getVolume() === 100');
});
await check('ปรับคีย์ มีเสียงออก และเพลงยังเดินต่อ', async () => {
  await tv.listen();
  // ต้นคลิปทีวีจำลองโหลดไม่ทันและสะดุดเอง แม้ไม่ได้ปรับคีย์ รอให้เดินนิ่ง 4 วินาทีก่อน
  await tv.wait('เพลงเดินนิ่ง', `(async () => { const p = window.karaoke.player.raw; const a = p.getCurrentTime(); await new Promise((r) => setTimeout(r, 4000)); return p.getCurrentTime() - a > 3.7; })()`, 40000);
  await phone.tap("document.getElementById('key-up')");
  await phone.tap("document.getElementById('key-up')");
  await phone.wait('คีย์ +2', "document.getElementById('key-text').textContent === '+2'");
  await sleep(1500);
  assert.equal(await tv.eval('window.karaoke.key.semis'), 2);
  const level = await tv.loudness();
  assert.ok(level > 0.001, `เสียงหลังปรับคีย์เงียบ (${level})`);
  const a = await tv.eval('window.karaoke.player.raw.getCurrentTime()');
  await sleep(6000);
  const b = await tv.eval('window.karaoke.player.raw.getCurrentTime()');
  assert.ok(b > a + 4.5, `เพลงสะดุด 6 วินาทีเดินแค่ ${b - a}`);
  await tv.eval('window.karaoke.player.raw.setVolume(10)');
  await sleep(800);
  const quiet = await tv.loudness();
  await tv.eval('window.karaoke.player.raw.setVolume(100)');
  assert.ok(quiet < level / 2, `ลดเสียงตอนปรับคีย์แล้วไม่เบาลง ${level} → ${quiet}`);
  await phone.shot(shot('phone-control.png'));
  return `ความดัง ${level.toFixed(3)} ลดเสียงเหลือ ${quiet.toFixed(3)} · 6 วินาทีเพลงเดิน ${(b - a).toFixed(1)}`;
});
await check('ข้ามต้องกดสองครั้ง แล้วขึ้นเพลงถัดไป คีย์กลับปกติ', async () => {
  const uid = (await tv.state()).current.uid;
  await phone.tap("document.getElementById('skip')");
  await sleep(600);
  assert.equal((await tv.state()).current.uid, uid);
  await phone.tap("document.getElementById('skip')");
  const cur = await tv.playing();
  assert.notEqual(cur.uid, uid);
  assert.equal(await tv.eval('window.karaoke.key.semis'), 0);
  return cur.title;
});
await check('ลบเพลงในคิว', async () => {
  await phone.tap("document.querySelector('[data-go=queue]')");
  await phone.tap("document.querySelector('#queue-list .row')");
  await phone.tap(byText('ลบ'));
  await tv.wait('คิวว่าง', 'window.karaoke.state.queue.length === 0');
  await phone.wait('มือถือบอกว่าว่าง', "!!document.querySelector('#queue-list .empty')");
});
done();
