// ขั้น 2: จอง 2 เพลง จบแล้วเพลงที่สองขึ้นเอง และปิดเปิดใหม่คิวยังอยู่
import { launch, check, done, assert, sleep, needsWindow } from './lib.js';
import fs from 'node:fs';

needsWindow();

let app = await launch({ port: 8802, headful: true });
const { profile } = app;
await app.playing();

await check('จอง 2 เพลง ใช้ seekTo ใกล้จบ เพลงที่สองขึ้นเอง', async () => {
  await app.key('F7');
  await app.book('ทะเลใจ');
  const first = await app.playing();
  await app.book('ซมซาน loso');
  await app.wait('คิวมี 1', 'window.karaoke.state.queue.length === 1');
  const second = (await app.state()).queue[0];
  assert.ok(first.title.includes('ทะเลใจ'), first.title);
  await app.finishSong();
  const now = await app.playing();
  assert.equal(now.id, second.id);
  return `${first.title} → ${now.title}`;
});

await check('ปิดแล้วเปิดใหม่ คิวยังอยู่', async () => {
  await app.book('ใจสั่งมา');
  await app.book('แพ้ใจ ใหม่');
  await app.wait('คิวมี 2', 'window.karaoke.state.queue.length === 2');
  const before = await app.state();
  await sleep(500);
  await app.close({ keepProfile: true });
  app = await launch({ port: 8802, profile, headful: true });
  await app.playing();
  const after = await app.state();
  assert.deepEqual(after.queue.map((e) => e.id), before.queue.map((e) => e.id));
  assert.equal(after.current.id, before.current.id, 'เพลงที่จองและยังร้องไม่จบเริ่มใหม่');
  return `คิว ${after.queue.length} เพลง`;
});

await app.close();
fs.rmSync(profile, { recursive: true, force: true });
done();
