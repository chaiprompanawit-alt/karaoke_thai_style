// หน้า Home: เปิดมาแล้วรอ ไม่เล่นเอง เริ่มได้ด้วยปุ่มเล่นเพลงรอ การจอง หรือคิวที่ค้างอยู่
import { launch, check, done, assert, sleep, root } from './lib.js';
import { GOOD, item } from './problem-tools.js';

const shots = decodeURIComponent(new URL('test/screenshots/', root).pathname);
const app = await launch({ port: 8827, headful: true, home: true });
const home = () => app.eval('document.body.dataset.home');
const click = async (id) => {
  const p = await app.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await app.click(p.x, p.y);
};
async function reopen(queue = []) {
  const state = { queue: queue.map((e, i) => ({ ...e, uid: i + 1 })), current: null, history: [], seq: queue.length };
  await app.eval(`localStorage.setItem('karaoke.v1', ${JSON.stringify(JSON.stringify(state))}); window.__old = 1; location.reload()`);
  await sleep(500);
  await app.wait('หน้า Home', "!window.__old && document.body.dataset.home === 'wait'");
}

await check('เปิดมาอยู่หน้า Home รูปขึ้น ปุ่มไม่ล้นจอ ไม่มีเพลงเล่นเอง', async () => {
  await app.wait('เครื่องเล่นพร้อม', '!!window.karaoke.player');
  assert.equal(await app.eval("(async () => { const i = new Image(); i.src = '/home.jpg'; await i.decode(); return i.naturalWidth; })()"), 1920);
  for (const [w, h] of [[1920, 1080], [1366, 768]]) {
    await app.size(w, h);
    await app.shot(`${shots}${w}x${h}-home.png`);
    const r = await app.eval("(() => { const b = document.getElementById('home-box'); const r = b.getBoundingClientRect(); return { right: r.right / innerWidth, top: r.top, bottom: r.bottom / document.getElementById('bar').getBoundingClientRect().top, over: b.scrollWidth > b.clientWidth }; })()");
    assert.ok(r.right < 0.45 && r.top > 0 && r.bottom < 1 && !r.over, JSON.stringify(r));
  }
  await sleep(5000);
  assert.equal(await home(), 'wait');
  assert.equal((await app.state()).current, null);
  assert.notEqual(await app.eval('window.karaoke.player.raw.getPlayerState()'), 1);
});

await check('คลิก "เล่นเพลงรอ": เพลงอัตโนมัติเล่น หน้า Home หายไป', async () => {
  const t = Date.now();
  await click('home-wait');
  const song = await app.playing();
  assert.ok(song.auto);
  assert.equal(await app.eval("document.getElementById('home').hidden"), true);
  return `${song.title} ใน ${((Date.now() - t) / 1000).toFixed(1)}s`;
});

await check('พิมพ์จองจากหน้า Home: เพลงที่จองเล่นเลย', async () => {
  await reopen();
  await app.type('ทะเลใจ');
  await app.wait('ผลค้นหา', "document.querySelectorAll('#results li.sel').length === 1");
  await sleep(700);
  await app.shot(`${shots}1366x768-home-typing.png`);
  assert.equal(await home(), 'wait');
  await app.key('Enter');
  const song = await app.playing();
  assert.ok(!song.auto && song.title.includes('ทะเลใจ'), song.title);
  assert.equal(await home(), 'off');
});

await check('มีคิวค้าง กด Enter: เพลงรอเล่นก่อน คิวอยู่ครบ', async () => {
  await reopen([item(GOOD[0], 'เพลงแรก'), item(GOOD[1], 'เพลงสอง')]);
  assert.ok((await app.text('home-queue')).includes('ร้องต่อ 2 เพลง'));
  await app.shot(`${shots}1366x768-home-queue.png`);
  await app.key('Enter');
  assert.ok((await app.playing()).auto);
  assert.equal((await app.state()).queue.length, 2);
});

await check('มีคิวค้าง คลิก "ร้องต่อ": เล่นเพลงแรกในคิว', async () => {
  await reopen([item(GOOD[0], 'เพลงแรก'), item(GOOD[1], 'เพลงสอง')]);
  await click('home-queue');
  assert.equal((await app.playing()).id, GOOD[0]);
});

await app.close();
done();
