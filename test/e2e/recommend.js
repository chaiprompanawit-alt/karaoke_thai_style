// การ์ดเพลงแนะนำช่วงกลางเพลง: เป็นคาราโอเกะ 3 เพลง จองด้วย F1–F3 หรือคลิก การ์ดวิ่งไปเข้าคิว
import { launch, check, done, assert, sleep, root } from './lib.js';
import { isKaraoke } from '../../lib/rank.js';

const shots = decodeURIComponent(new URL('test/screenshots/', root).pathname);
const app = await launch({ port: 8825, headful: true });
await app.size(1920, 1080);
await app.playing();
// จำลองเฉพาะเวลา เพราะ Chrome ที่ซ่อนหน้าต่าง ข้ามไปกลางเพลงแล้ว YouTube เริ่มคลิปใหม่จากต้น
const seek = (part) => app.eval(`(() => { const p = window.karaoke.player.raw; const t = p.getDuration() * ${part}; p.getCurrentTime = () => t; })()`);
const recs = () => app.eval('window.karaoke.recs');
const queue = async () => (await app.state()).queue;

async function cardsFor(label) {
  assert.equal((await recs()).on, false, 'ต้นเพลงต้องยังไม่ขึ้น');
  await seek(0.3);
  await app.wait('หาเพลงแนะนำเสร็จ', 'window.karaoke.recs.cards.length === 3', 60000);
  assert.equal((await recs()).on, false, 'ยังไม่ถึงกลางเพลง');
  await seek(0.5);
  await app.wait('การ์ดขึ้น', 'window.karaoke.recs.on', 15000);
  const { cards } = await recs();
  assert.ok(cards.every(isKaraoke), cards.map((c) => c.title).join(' / '));
  assert.equal(new Set(cards.map((c) => c.id)).size, 3);
  return `${label} ${(await app.state()).current.title}\n      ${cards.map((c) => `${c.channel}: ${c.title}`).join('\n      ')}`;
}

await check('เพลงต้นฉบับ: แนะนำเป็นคาราโอเกะ 3 เพลง', () => cardsFor('จาก'));

await check('การ์ดอยู่ซ้ายครึ่งบน ภาพปกโหลดครบ', async () => {
  await sleep(1500);
  const r = await app.eval(`(() => { const b = document.getElementById('recs').getBoundingClientRect(); return { left: b.left, right: b.right, bottom: b.bottom, imgs: [...document.querySelectorAll('#recs img')].map((i) => i.naturalWidth) }; })()`);
  assert.ok(r.left < 30 && r.right < 1920 / 3 && r.bottom < 1080 * 0.55, JSON.stringify(r));
  assert.ok(r.imgs.every((w) => w > 100), JSON.stringify(r.imgs));
  await app.shot(`${shots}1920x1080-recommend.png`);
  await app.size(1366, 768);
  await app.shot(`${shots}1366x768-recommend.png`);
  await app.size(1920, 1080);
});

await check('F2 จองใบที่สอง การ์ดวิ่งถึงตัวเลขคิวแล้วหายไป กดซ้ำไม่จองซ้ำ', async () => {
  const { cards } = await recs();
  await app.key('F2');
  assert.equal(await app.eval("document.querySelectorAll('.ghost').length"), 1);
  await app.eval("document.querySelector('.ghost').getAnimations()[0].pause(), document.querySelector('.ghost').getAnimations()[0].currentTime = 400, 0");
  await app.shot(`${shots}1920x1080-fly.png`);
  const gap = await app.eval(`(() => { const g = document.querySelector('.ghost'); g.getAnimations()[0].currentTime = 849; const a = g.getBoundingClientRect(), b = document.getElementById('count').getBoundingClientRect(); const d = Math.hypot(a.left + a.width / 2 - b.left - b.width / 2, a.top + a.height / 2 - b.top - b.height / 2); g.getAnimations()[0].play(); return d; })()`);
  assert.ok(gap < 20, `ห่างจากตัวเลขคิว ${gap}`);
  await app.wait('การ์ดที่วิ่งหายไป', "document.querySelectorAll('.ghost').length === 0", 3000);
  await app.key('F2');
  assert.deepEqual((await queue()).map((e) => e.id), [cards[1].id]);
});

await check('คลิกการ์ดใบแรกก็จองได้', async () => {
  const { cards } = await recs();
  const [x, y] = await app.eval("(() => { const b = document.querySelector('#rec-list li').getBoundingClientRect(); return [b.left + 40, b.top + 20]; })()");
  await app.click(x, y);
  await sleep(200);
  assert.deepEqual((await queue()).map((e) => e.id), [cards[1].id, cards[0].id]);
});

await check('พิมพ์หาเพลงอยู่ การ์ดหลบ เลือกผลค้นหาแล้วการ์ดวิ่งเหมือนกัน', async () => {
  await app.type('ทะเลใจ');
  await sleep(500);
  assert.equal(await app.eval("getComputedStyle(document.getElementById('recs')).opacity"), '0');
  await app.wait('ผลค้นหา', "!!document.querySelector('#results li.sel')", 20000);
  await app.key('Enter');
  assert.equal(await app.eval("document.querySelectorAll('.ghost').length"), 1);
  await sleep(1200);
  assert.equal((await queue()).length, 3);
  await app.key('ArrowDown');
  await sleep(300);
  await sleep(5200);
  assert.equal(await app.eval('window.karaoke.mode'), 'none', 'คิวปิดเองใน 5 วินาที');
});

await check('เมาส์: คลิกผลค้นหาเพื่อจอง คลิกตัวเลขคิวเปิดคิว คลิกแรกเลือก คลิกซ้ำเล่น', async () => {
  const click = async (selector) => {
    const [x, y] = await app.eval(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
    await app.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await app.click(x, y);
    await sleep(150);
  };
  await app.type('ซมซาน');
  await app.wait('ผลค้นหา', "document.querySelectorAll('#results li:not(.empty)').length === 5", 20000);
  const second = await app.eval("document.querySelectorAll('#results li .title')[1].textContent");
  await click('#results li:nth-child(2)');
  assert.equal((await queue()).at(-1).title, second);
  assert.equal(await app.eval("document.activeElement.id"), 'q', 'คลิกแล้วต้องพิมพ์ต่อได้');
  await click('#count');
  assert.equal(await app.eval('window.karaoke.mode'), 'queue');
  const before = (await app.state()).current.uid;
  const target = (await queue())[1];
  await click('#queue li:nth-child(2)');
  assert.equal((await app.state()).current.uid, before, 'คลิกแรกต้องไม่ตัดเพลง');
  await seek(0);
  await click('#queue li:nth-child(2)');
  assert.equal((await app.state()).current.uid, target.uid);
  await app.playing();
  await app.wait('เริ่มนับเพลงใหม่', `window.karaoke.recs.uid === ${target.uid}`);
  await seek(0.3);
  await app.wait('เพลงแนะนำชุดใหม่', 'window.karaoke.recs.cards.length === 3', 30000);
  await seek(0.5);
  await app.wait('การ์ดขึ้น', 'window.karaoke.recs.on');
});

await check('การ์ดหายเองหลัง 25 วินาที', async () => {
  await app.eval('(() => { const p = window.karaoke.player.raw; const t = p.getCurrentTime() + 26; p.getCurrentTime = () => t; })()');
  await app.wait('การ์ดหาย', '!window.karaoke.recs.on', 8000);
});

await check('เพลงคาราโอเกะ: แนะนำเป็นคาราโอเกะ 3 เพลง ไม่ซ้ำกับในคิว', async () => {
  await seek(0);
  await app.key('F5');
  await app.playing();
  await sleep(1200);
  const queued = (await queue()).map((e) => e.id);
  const note = await cardsFor('จาก');
  assert.ok((await recs()).cards.every((c) => !queued.includes(c.id)));
  return note;
});

await app.close();
done();
