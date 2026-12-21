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
const mode = () => app.eval('document.body.dataset.mode');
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

await check('พิมพ์แล้วเลือกด้วย ← →, Enter จอง, Shift+Enter แทรกถัดไป, Esc ล้าง', async () => {
  assert.equal(await mode(), 'none');
  await app.type('ใจสั่งมา');
  assert.equal(await mode(), 'search');
  await rowsReady();
  await app.key('ArrowRight');
  await app.key('ArrowRight');
  await app.key('ArrowLeft');
  assert.equal(await app.eval("[...document.querySelectorAll('#results li')].findIndex((li) => li.className === 'sel')"), 1);
  const picked = await app.eval("document.querySelector('#results li.sel .title').textContent");
  await app.key('Enter');
  await app.wait('คิวมี 1', 'window.karaoke.state.queue.length === 1');
  assert.equal((await app.state()).queue[0].title, picked);
  assert.equal(await mode(), 'none', 'จองแล้วหน้าต่างพิมพ์ปิด');
  await app.type('ซมซาน');
  await rowsReady();
  await app.key('Enter', { shift: true });
  await app.wait('คิวมี 2', 'window.karaoke.state.queue.length === 2');
  assert.ok((await app.state()).queue[0].title.includes('ซมซาน'));
  await app.type('ค้าง');
  await app.key('Escape');
  assert.equal(await value(), '');
  return `เลือกใบที่สอง "${picked}"`;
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

await check('พิมพ์ค้างไว้แล้วกด ↑↓ เปิดคิว: คำเดิมยังอยู่ Esc กลับไปหน้าต่างพิมพ์ พิมพ์ ข ในคิวไม่ย้ายเพลง', async () => {
  const before = await ids();
  await app.type('ทะเล');
  await app.key('ArrowUp');
  assert.equal(await mode(), 'queue');
  await app.key('Escape');
  assert.deepEqual([await mode(), await value()], ['search', 'ทะเล']);
  await app.key('Escape');
  assert.deepEqual([await mode(), await value()], ['none', '']);
  await app.key('ArrowDown');
  await app.key('Minus'); // ปุ่มเดียวกับ ข
  assert.deepEqual([await mode(), await value()], ['search', '-']);
  assert.deepEqual(await ids(), before);
  await app.key('Escape');
});

await check('ไม่กดอะไร 8 วินาที คิวปิดเอง', async () => {
  await app.key('ArrowDown');
  await sleep(5000);
  await app.key('ArrowDown');
  await sleep(5000);
  assert.equal(await mode(), 'queue', 'กดอยู่ต้องไม่ปิด');
  await app.wait('คิวปิด', "document.body.dataset.mode === 'none'", 5000);
});

await check('ในคิว: ↑↓ เลือก, Shift+↑↓ ย้าย, Delete ลบ, Enter เล่นทันทีแล้วปิดคิว', async () => {
  const before = await ids();
  await app.key('ArrowDown');
  await app.key('ArrowDown');
  await app.key('ArrowUp', { shift: true });
  assert.deepEqual(await ids(), [before[1], before[0], before[2], before[3]]);
  await app.key('ArrowDown', { shift: true });
  assert.deepEqual(await ids(), before);
  await app.key('Delete');
  assert.deepEqual(await ids(), [before[0], before[2], before[3]]);
  await app.key('Enter');
  await app.wait('เล่นเพลงที่เลือก', `window.karaoke.state.current.id === ${JSON.stringify(before[2])}`);
  assert.equal(await count(), 2);
  assert.equal(await mode(), 'none');
  await app.playing();
});

await check('ยังไม่ได้ติดตั้งส่วนเสริม กด Ctrl+↑: บอกว่าต้องทำอะไร คิวไม่เปิด', async () => {
  await app.key('ArrowUp', { ctrl: true });
  assert.ok((await app.text('msg')).includes('ส่วนเสริม'));
  assert.equal(await mode(), 'none');
  assert.equal(await app.text('key'), 'คีย์ปกติ');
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
  const rect = (s) => document.querySelector(s).getBoundingClientRect();
  const shown = (s) => getComputedStyle(document.querySelector(s)).opacity === '1';
  const f = rect('#stage iframe');
  const free = (x, y) => document.elementFromPoint(f.x + f.width * x, f.y + f.height * y)?.tagName === 'IFRAME';
  const inside = (r) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
  const cards = [...document.querySelectorAll('#results li')];
  const clipped = (n) => n.scrollWidth > n.clientWidth + 1;
  return { frame: [Math.round(f.width), Math.round(f.height)], barBelow: f.bottom <= rect('#bar').top + 0.5, barInside: inside(rect('#bar')),
    search: shown('#search'), queue: shown('#side'), searchBottom: rect('#search').bottom / f.bottom, sideBottom: rect('#side').bottom <= rect('#bar').top + 2,
    all: [[0.5, 0.5], [0.02, 0.02], [0.98, 0.98], [0.02, 0.98], [0.98, 0.02]].every(([x, y]) => free(x, y)), lowerHalf: free(0.5, 0.55) && free(0.02, 0.98) && free(0.98, 0.98), left: free(0.3, 0.5),
    cards: cards.length, cardsInside: cards.every((c) => inside(c.getBoundingClientRect()) && c.scrollHeight <= c.clientHeight + 1), barOverflow: clipped(document.querySelector('#bar')),
    font: parseFloat(getComputedStyle(cards.find((c) => c.querySelector('.title'))?.firstChild || document.body).fontSize), nowFont: parseFloat(getComputedStyle(document.querySelector('#now-line')).fontSize) };
})()`);

for (const [w, h] of [[1920, 1080], [1366, 768]]) {
  await check(`หน้าจอ ${w}×${h}: วิดีโอไม่ขยับ หน้าต่างลอยขึ้นทีละอัน ครึ่งล่างไม่โดนบังตอนพิมพ์`, async () => {
    await app.size(w, h);
    await sleep(6200); // ให้ข้อความแจ้งหายก่อน
    const idle = await layout();
    await app.shot(`${shots}${w}x${h}-idle.png`);
    await app.type('ทะเลใจ');
    await rowsReady();
    await sleep(700);
    const typing = await layout();
    await app.shot(`${shots}${w}x${h}-typing.png`);
    await app.key('Escape');
    await app.key('ArrowDown');
    await sleep(300);
    const queue = await layout();
    await app.shot(`${shots}${w}x${h}-queue.png`);
    await app.key('Escape');
    for (const s of [idle, typing, queue]) {
      assert.deepEqual(s.frame, idle.frame);
      assert.ok(s.barBelow && s.barInside && !s.barOverflow, JSON.stringify(s));
    }
    assert.deepEqual([idle, typing, queue].map((s) => [s.search, s.queue]), [[false, false], [true, false], [false, true]]);
    assert.ok(idle.all, 'ไม่มีหน้าต่างลอย ต้องกดวิดีโอได้ทุกจุด');
    assert.ok(typing.lowerHalf && typing.searchBottom < 0.5, JSON.stringify(typing));
    assert.ok(typing.cards === 5 && typing.cardsInside, JSON.stringify(typing));
    assert.ok(queue.left && queue.sideBottom, JSON.stringify(queue));
    if (h === 1080) assert.ok(typing.font >= 24 && typing.nowFont >= 28, JSON.stringify(typing));
    return `วิดีโอ ${idle.frame.join('×')} หน้าต่างพิมพ์สูง ${Math.round(typing.searchBottom * 100)}% ของวิดีโอ`;
  });
}

await app.close();
done();
