// ปิดโปรแกรม: ปุ่มปิดหรือปิดหน้าต่างเอง เซิร์ฟเวอร์ต้องดับตาม แต่โหลดหน้าใหม่ต้องไม่ดับ
import { launch, check, done, assert, sleep, serverPid, waitFor, root } from './lib.js';

const shots = decodeURIComponent(new URL('test/screenshots/', root).pathname);
const PORT = 8829;
const ended = (app) => waitFor('Chrome ปิด', () => app.child.exitCode !== null || app.child.signalCode !== null, 10000);
const serverOff = () => waitFor('เซิร์ฟเวอร์ดับ', () => !serverPid(PORT), 10000);
const press = async (app) => {
  const p = await app.eval("(() => { const r = document.getElementById('power').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
  await app.click(p.x, p.y);
};

await check('หน้า Home กดปุ่มปิดครั้งเดียว: หน้าต่างและเซิร์ฟเวอร์ปิด', async () => {
  const app = await launch({ port: PORT, headful: true, home: true });
  await app.wait('พร้อม', "document.body.dataset.home === 'wait' && !!window.karaoke.player");
  await press(app).catch(() => {}); // หน้าต่างปิดไปก่อนตอบ
  await ended(app);
  await serverOff();
});

await check('มีเพลงเล่นอยู่: กดครั้งแรกถามก่อน ครั้งที่สองปิด', async () => {
  const app = await launch({ port: PORT, headful: true });
  await app.playing();
  await app.size(1366, 768);
  await press(app);
  await sleep(300);
  assert.equal(await app.text('power'), 'กดอีกครั้งเพื่อปิด');
  await app.shot(`${shots}1366x768-power.png`);
  assert.ok(await app.eval("(() => { const b = document.getElementById('bar'); return b.scrollWidth <= b.clientWidth + 1; })()"), 'แถบล่างล้น');
  await sleep(4000);
  assert.equal(await app.text('power'), 'ปิด', 'ไม่กดซ้ำต้องกลับเหมือนเดิม');
  assert.ok(serverPid(PORT));
  await press(app);
  await sleep(200);
  await press(app).catch(() => {});
  await ended(app);
  await serverOff();
});

await check('โหลดหน้าใหม่เซิร์ฟเวอร์ไม่ดับ ปิดหน้าต่างเองเซิร์ฟเวอร์ดับตาม', async () => {
  const app = await launch({ port: PORT, headful: true });
  await app.playing();
  const pid = serverPid(PORT);
  await app.eval('window.__old = 1; location.reload()');
  await app.wait('โหลดใหม่', "!window.__old && document.body.dataset.home === 'wait'");
  await sleep(6000);
  assert.equal(serverPid(PORT), pid);
  await app.close({ keepServer: true });
  await serverOff();
});
done();
