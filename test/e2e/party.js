// ชื่อคนร้อง ป้ายเพลงต่อไป เสียงเชียร์ และคะแนนท้ายเพลง
import { launch, check, done, assert, sleep, root } from './lib.js';

const shots = decodeURIComponent(new URL('test/screenshots/', root).pathname);
const app = await launch({ port: 8831, headful: true, home: true });
await app.size(1366, 768);
const seek = (left) => app.eval(`(() => { const p = window.karaoke.player.raw; const t = p.getDuration() - ${left}; p.getCurrentTime = () => t; })()`);
const next = () => app.eval('document.body.dataset.next');
const scoreShown = () => app.eval("!document.getElementById('score').hidden");
const clickOn = async (id) => {
  const p = await app.eval(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await app.click(p.x, p.y);
};

await check('พิมพ์ /ชื่อ ต่อท้าย: ใบที่เลือกไม่เปลี่ยน ชื่อขึ้นในคิวและตอนร้อง', async () => {
  await app.type('ทะเลใจ');
  await app.wait('ผลค้นหา', "document.querySelectorAll('#results li.sel').length === 1");
  await app.key('ArrowRight');
  const picked = await app.eval("document.querySelector('#results li.sel .title').textContent");
  await app.type(' /ต');
  await app.type('้น');
  assert.equal(await app.eval("document.querySelector('#results li.sel .title').textContent"), picked);
  assert.ok((await app.text('suggest')).includes('คนร้อง: ต้น'));
  await sleep(300);
  await app.shot(`${shots}1366x768-singer.png`);
  await app.key('Enter');
  const song = await app.playing();
  assert.equal(song.title, picked);
  assert.equal(await app.text('now-singer'), 'ต้น');
  await app.book('ซมซาน loso @พี่แนน');
  await app.wait('คิวมี 1', 'window.karaoke.state.queue.length === 1');
  assert.equal((await app.state()).queue[0].singer, 'พี่แนน');
  await app.key('ArrowDown');
  assert.ok((await app.text('queue')).includes('พี่แนน'));
  await sleep(300);
  await app.shot(`${shots}1366x768-singer-queue.png`);
  await app.key('Escape');
});

await check('เหลือ 15 วินาที ป้ายขึ้นว่าใครเตรียมตัว ก่อนหน้านั้นไม่ขึ้น', async () => {
  await seek(40);
  await sleep(1300);
  assert.equal(await next(), 'off');
  await seek(12);
  await app.wait('ป้ายขึ้น', "document.body.dataset.next === 'on'", 3000);
  assert.equal(await app.text('up-label'), 'พี่แนน เตรียมตัว');
  await sleep(6500); // ให้ข้อความแจ้งหายก่อนถ่ายภาพ
  await app.shot(`${shots}1366x768-up-next.png`);
});

await check('F9 เชียร์: ไฟล์เสียงเล่นจริง กระดาษสีขึ้นแล้วเก็บหมด เพลงไม่สะดุด', async () => {
  await app.eval(`window.__played = []; { const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { const p = play.call(this); p.then(() => __played.push(this.src)); return p; }; }`);
  await app.key('F9');
  await app.wait('เสียงเล่น', 'window.__played.length === 1', 3000);
  await sleep(500);
  assert.ok((await app.eval("document.querySelectorAll('.bit').length")) > 50);
  await app.shot(`${shots}1366x768-cheer.png`);
  await clickOn('cheer');
  await app.wait('เสียงที่สอง', 'window.__played.length === 2', 3000);
  assert.notEqual(...(await app.eval('window.__played')));
  await app.wait('กระดาษหมด', "document.querySelectorAll('.bit').length === 0", 6000);
  await app.playing(3000);
});

await check('เพลงจองจบ: คะแนนขึ้นพร้อมชื่อ แล้วไปเพลงต่อไปเอง', async () => {
  const uid = (await app.state()).queue[0].uid;
  await app.eval('window.karaoke.songEnded()');
  assert.ok(await scoreShown());
  await app.wait('คำแซว', "!!document.getElementById('score-remark').textContent", 4000);
  const score = Number(await app.text('score-num'));
  assert.ok(score >= 80 && score <= 100, `${score}`);
  assert.equal(await app.text('score-who'), 'ต้น ได้');
  await sleep(400);
  await app.shot(`${shots}1366x768-score.png`);
  await app.wait('เพลงต่อไป', `window.karaoke.state.current?.uid === ${uid}`, 9000);
  assert.equal(await scoreShown(), false);
  return `${score} ${await app.text('score-remark')}`;
});

await check('ระหว่างโชว์คะแนน กด F5 ไปเพลงต่อไปทันที และเพลงอัตโนมัติไม่มีคะแนน', async () => {
  await app.eval('window.karaoke.songEnded()');
  assert.ok(await scoreShown());
  await app.key('F5');
  assert.equal(await scoreShown(), false);
  const auto = await app.playing();
  assert.ok(auto.auto);
  const { uid } = (await app.state()).current;
  await app.eval('window.karaoke.songEnded()');
  assert.equal(await scoreShown(), false);
  await app.wait('เพลงใหม่', `window.karaoke.state.current && window.karaoke.state.current.uid !== ${uid}`);
  await sleep(7500);
  assert.notEqual((await app.state()).current.uid, uid);
});

await check('ปิดคะแนนที่สวิตช์: เพลงจองจบแล้วไปต่อเลย และจำค่าไว้', async () => {
  await app.key('ArrowDown');
  await sleep(200);
  await clickOn('score-toggle');
  assert.equal(await app.eval("localStorage.getItem('karaoke.score')"), 'off');
  await app.key('Escape');
  await app.book('ใจสั่งมา');
  await app.wait('คิวมี 1', 'window.karaoke.state.queue.length === 1');
  await app.key('F5');
  await app.playing();
  await app.eval('window.karaoke.songEnded()');
  assert.equal(await scoreShown(), false);
});

await app.close();
done();
