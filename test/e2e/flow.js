// ขั้น 3: ใช้ทั้งโปรแกรมด้วยคีย์บอร์ดอย่างเดียว ปุ่มทุกแถว และหน้าจอสองขนาด
import { introSeconds } from '../../lib/rank.js';
import { launch, check, done, assert, sleep, waitFor, root } from './lib.js';

const shots = decodeURIComponent(new URL('test/screenshots/', root).pathname);
const app = await launch({ port: 8804, headful: true });
await app.size(1920, 1080);
const count = () => app.eval('window.karaoke.state.queue.length');
const ids = () => app.eval('window.karaoke.state.queue.map((e) => e.id)');
const value = () => app.eval("document.getElementById('q').value");
const current = () => app.eval('window.karaoke.state.current');
const rowsReady = () => app.wait('ผลค้นหา', "document.querySelectorAll('#results li.sel').length === 1");
await app.eval('window.__marker = 1');
await app.playing();

await check('ภาพใช้งานสำเร็จ: เพลงเล่นเอง → พิมพ์ ทะเลใจ → Enter → เพลงเดิมจบ ทะเลใจขึ้นเอง → คิวหมด มีเพลงมาต่อ', async () => {
  const auto = await app.playing();
  assert.ok(auto.auto);
  await app.type('ทะเลใจ');
  await app.key('Enter'); // กดก่อนผลค้นมา
  assert.equal(await value(), '');
  await app.wait('คิวมี 1', 'window.karaoke.state.queue.length === 1');
  await app.finishSong();
  const song = await app.playing();
  assert.ok(song.title.includes('ทะเลใจ') && !song.auto, song.title);
  await app.finishSong();
  const next = await app.playing();
  assert.ok(next.auto && !next.title.includes('ทะเลใจ'), next.title);
  return `${auto.title} → ${song.title} → ${next.title}`;
});

await check('พิมพ์แล้วเลือกด้วย ↑↓, Enter จอง, Shift+Enter แทรกถัดไป, Esc ล้าง', async () => {
  await app.type('ใจสั่งมา');
  await rowsReady();
  await app.key('ArrowDown');
  const picked = await app.eval("document.querySelector('#results li.sel .title').textContent");
  await app.key('Enter');
  await app.wait('คิวมี 1', 'window.karaoke.state.queue.length === 1');
  assert.equal((await app.state()).queue[0].title, picked);
  await app.type('ซมซาน');
  await rowsReady();
  await app.key('Enter', { shift: true });
  await app.wait('คิวมี 2', 'window.karaoke.state.queue.length === 2');
  assert.ok((await app.state()).queue[0].title.includes('ซมซาน'));
  await app.type('ค้าง');
  await app.key('Escape');
  assert.equal(await value(), '');
  return `เลือกแถวสอง "${picked}"`;
});

await check('กด Enter สองเพลงติดกันก่อนผลมา คิวเรียงตามที่พิมพ์ และผลคำเก่าไม่ทับคำใหม่', async () => {
  await app.book('ล่องเรือหารัก');
  await app.book('แพ้ใจ ใหม่');
  await app.wait('คิวมี 4', 'window.karaoke.state.queue.length === 4');
  const q = (await app.state()).queue;
  assert.ok(q[2].title.includes('ล่องเรือหารัก') && q[3].title.includes('แพ้ใจ'), `${q[2].title} / ${q[3].title}`);
  await app.type('สาวเลยยังรอ');
  await sleep(520); // ส่งคำแรกไปค้นแล้ว
  await app.key('Escape');
  await app.type('คุกกี้เสี่ยงทาย');
  await rowsReady();
  await sleep(1500);
  const title = await app.eval("document.querySelector('#results li .title').textContent");
  assert.ok(title.includes('คุกกี้'), title);
  await app.key('Escape');
});

await check('ในคิว: ↑↓ เลือก, - + เลื่อน (ใช้ปุ่มจริงแม้แป้นไทย), Delete ลบ, Enter เล่นทันที', async () => {
  const before = await ids();
  await app.key('ArrowDown');
  await app.key('ArrowDown');
  await app.key('Minus');
  assert.deepEqual(await ids(), [before[1], before[0], before[2], before[3]]);
  await app.key('Equal');
  assert.deepEqual(await ids(), before);
  await app.key('NumpadSubtract');
  await app.key('NumpadAdd');
  assert.deepEqual(await ids(), before);
  await app.key('Delete');
  assert.deepEqual(await ids(), [before[0], before[2], before[3]]);
  await app.key('Enter');
  await app.wait('เล่นเพลงที่เลือก', `window.karaoke.state.current.id === ${JSON.stringify(before[2])}`);
  assert.equal(await count(), 2);
  await app.playing();
});

await check('F5 ข้ามเพลงโดยไม่รีโหลดหน้า', async () => {
  const next = (await ids())[0];
  await app.key('F5');
  await app.wait('เปลี่ยนเพลง', `window.karaoke.state.current?.id === ${JSON.stringify(next)}`);
  assert.equal(await app.eval('window.__marker'), 1);
  await app.playing();
});

await check('F6 หยุดชั่วคราว / เล่นต่อ', async () => {
  await app.key('F6');
  await app.wait('หยุด', 'window.karaoke.player.raw.getPlayerState() === 2');
  await app.key('F6');
  await app.playing();
});

await check('Home เริ่มเพลงเดิมใหม่', async () => {
  await app.eval('window.karaoke.player.raw.seekTo(60, true)');
  await app.wait('ไปที่ 60', 'window.karaoke.player.raw.getCurrentTime() > 55');
  const id = (await current()).id;
  await app.key('Home');
  const start = introSeconds((await app.state()).current); // GMM Karaoke เริ่มหลังอินโทรของค่าย
  await app.wait('กลับต้นเพลง', `window.karaoke.player.raw.getCurrentTime() < ${start + 8}`);
  assert.equal((await current()).id, id);
});

await check('F7 หยุดและไม่เปิดเพลงเอง จนกด F5', async () => {
  const waiting = await count();
  await app.key('F7');
  await sleep(4000);
  assert.equal(await current(), null);
  assert.equal(await count(), waiting);
  assert.ok((await app.text('now-title')).includes('หยุดอยู่'));
  await app.key('F5');
  await app.playing();
});

await check('F7 แล้วจองเพลงใหม่ ก็เล่นต่อ', async () => {
  await app.key('F7');
  await app.book('ทะเลใจ');
  await app.playing();
});

await check('คลิกที่วิดีโอแล้วปุ่มยังใช้ได้', async () => {
  const box = await app.eval("(() => { const r = document.getElementById('stage').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
  await app.click(box.x, box.y);
  await sleep(1200);
  assert.equal(await app.eval('document.activeElement.id'), 'q', 'โฟกัสกลับมาที่ช่องพิมพ์');
  await app.type('ซมซาน');
  assert.equal(await value(), 'ซมซาน');
  await app.key('Escape');
  const marker = (await current()).uid;
  await app.click(box.x, box.y);
  await sleep(1200);
  await app.key('F5');
  await app.wait('ข้ามได้หลังคลิก', `window.karaoke.state.current && window.karaoke.state.current.uid !== ${marker}`);
  await app.playing();
});

await check('เปิดหน้าต่างที่สอง: ขึ้นข้อความแทน ไม่เล่นซ้อน', async () => {
  const { targetId } = await app.send('Target.createTarget', { url: 'http://localhost:8804/' });
  const { sessionId } = await app.send('Target.attachToTarget', { targetId, flatten: false });
  const out = await waitFor('ข้อความหน้าต่างสอง', async () => {
    const list = await (await fetch('http://127.0.0.1:9804/json')).json();
    const tab = list.find((t) => t.id === targetId);
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    const got = await new Promise((r) => {
      ws.onmessage = (m) => r(JSON.parse(m.data).result?.result?.value);
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { returnByValue: true, expression: "({ hidden: document.getElementById('blocked').hidden, text: document.getElementById('blocked').textContent, player: !!window.karaoke?.player })" } }));
    });
    ws.close();
    return got && !got.hidden && got;
  });
  assert.equal(out.player, false);
  await app.send('Target.closeTarget', { targetId });
  return out.text;
});

// จัดคิวให้มีชื่อยาวก่อนถ่ายภาพ
for (const name of ['ทะเลใจ bao-non', 'คุกกี้เสี่ยงทาย', 'loso ซมซาน']) await app.book(name);
await app.wait('คิว', 'window.karaoke.state.queue.length >= 3');
await app.playing();

const layout = () => app.eval(`(() => {
  const box = (id) => document.getElementById(id).getBoundingClientRect();
  const px = (s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize);
  const stage = box('stage'), bar = box('bar'), side = box('side'), frame = document.querySelector('#stage iframe').getBoundingClientRect();
  const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const center = [[0.5, 0.5], [0.02, 0.02], [0.98, 0.98], [0.02, 0.98], [0.98, 0.02]].every(([x, y]) => document.elementFromPoint(frame.x + frame.width * x, frame.y + frame.height * y)?.tagName === 'IFRAME');
  const rows = [...document.querySelectorAll('#results li')].map((li) => li.getBoundingClientRect());
  return { overlap: hit(stage, bar) || hit(stage, side), uncovered: center, frame: [Math.round(frame.width), Math.round(frame.height)],
    pageOverflow: document.documentElement.scrollWidth > innerWidth || bar.bottom > innerHeight + 0.5,
    rowsInside: rows.every((r) => r.bottom <= innerHeight && r.right <= innerWidth), rows: rows.length,
    resultFont: document.querySelector('#results li') ? px('#results li') : null, nowFont: px('#now-line') };
})()`);

for (const [w, h] of [[1920, 1080], [1366, 768]]) {
  await check(`หน้าจอ ${w}×${h} ตอนพิมพ์และไม่พิมพ์: ไม่มีอะไรทับวิดีโอ ไม่ล้น`, async () => {
    await app.size(w, h);
    const idle = await layout();
    await app.shot(`${shots}${w}x${h}-idle.png`);
    await app.type('ทะเลใจ');
    await rowsReady();
    await sleep(600);
    const typing = await layout();
    await app.shot(`${shots}${w}x${h}-typing.png`);
    await app.key('Escape');
    for (const s of [idle, typing]) {
      assert.ok(!s.overlap && s.uncovered && !s.pageOverflow, JSON.stringify(s));
      assert.ok(s.frame[1] >= 200);
    }
    assert.ok(typing.rows === 5 && typing.rowsInside, JSON.stringify(typing));
    assert.ok(idle.frame[1] > typing.frame[1], 'ตอนไม่พิมพ์วิดีโอใหญ่ขึ้น');
    if (h === 1080) assert.ok(typing.resultFont >= 24 && typing.nowFont >= 28, JSON.stringify(typing));
    return `วิดีโอ ${idle.frame.join('×')} / ตอนพิมพ์ ${typing.frame.join('×')} ตัวอักษรผลค้น ${typing.resultFont.toFixed(1)}px ชื่อเพลง ${typing.nowFont.toFixed(1)}px`;
  });
}

await app.close();
done();
