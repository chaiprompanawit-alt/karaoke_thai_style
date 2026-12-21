// ขั้น 5: จำลองตารางปัญหา ยกเว้นแถวค้าง 45 วินาที (stall.js) กรณีที่ต้องรอนานอยู่ใน problem-*.js
import { launch, check, done, assert, sleep } from './lib.js';
import { GOOD, item, problemTools } from './problem-tools.js';

const app = await launch({ port: 8805, headful: true });
await app.playing();
const { load, seen, log } = problemTools(app);

await check('คลิปหาย/ห้ามฝัง (100, 101, 150): ใช้คลิปสำรอง', async () => {
  await load([item('aaaaaaaaaaa', 'เพลงคลิปหาย', [GOOD[0]])]);
  const now = await app.playing();
  assert.equal(now.id, GOOD[0]);
  assert.ok((await seen()).includes('ใช้คลิปสำรอง'));
  return (await log()).join(' ; ');
});

await check('สำรองหมด: ข้ามพร้อมบอกชื่อเพลง', async () => {
  await load([item('aaaaaaaaaaa', 'เพลงคลิปหาย'), item(GOOD[0], 'เพลงดี')]);
  assert.equal((await app.playing()).id, GOOD[0]);
  assert.ok((await seen()).includes('ข้ามเพลง เพลงคลิปหาย'), await seen());
});

await check('error 2/5: ลองซ้ำ 1 ครั้งแล้วใช้คลิปสำรอง', async () => {
  await load([item(GOOD[1], 'เพลงแรก', [GOOD[0]])]);
  await app.playing();
  await app.eval('window.__log.length = 0; window.karaoke.handleProblem(5)');
  await sleep(2500);
  assert.equal((await app.playing()).id, GOOD[1], 'ครั้งแรกเล่นคลิปเดิมซ้ำ');
  await app.eval('window.karaoke.handleProblem(5)');
  assert.equal((await app.playing()).id, GOOD[0]);
  return (await log()).join(' ; ');
});

await check('error 153: หยุด บอกให้เปิดผ่านตัวเปิด ไม่ข้ามเพลง', async () => {
  await load([item(GOOD[0], 'เพลงแรก'), item(GOOD[1], 'เพลงสอง')]);
  await app.playing();
  await app.eval('window.karaoke.handleProblem(153)');
  await app.key('F5');
  await sleep(5000);
  const s = await app.state();
  assert.equal(s.queue.length, 1);
  assert.equal(s.current.id, GOOD[0]);
  assert.ok((await app.text('msg')).includes('start.sh'));
});

await check('เน็ตหลุด: ขึ้นข้อความ เน็ตกลับแล้วเล่นต่อเอง', async () => {
  await load([item(GOOD[0], 'เพลงแรก')]);
  await app.playing();
  await app.send('Network.enable');
  const net = (offline) => app.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await net(true);
  await app.eval("window.karaoke.handleProblem('stall')");
  assert.ok((await app.text('msg')).includes('ต่อ YouTube ไม่ได้'));
  await net(false);
  assert.equal((await app.playing()).id, GOOD[0]);
});

await app.close();
done();
