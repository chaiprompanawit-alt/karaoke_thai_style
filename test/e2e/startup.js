// จับเวลาเปิดครั้งแรกโดยไม่มีประวัติ รันเดี่ยวเพราะ Chrome หลายตัวพร้อมกันทำให้เวลาเพี้ยน
import { launch, check, done, assert } from './lib.js';

await check('เปิดครั้งแรกไม่มีประวัติ กดเริ่มที่หน้า Home ทันที เพลงเล่นใน 10 วินาที ทั้ง 3 รอบ', async () => {
  const times = [];
  for (let i = 0; i < 3; i++) {
    const started = Date.now();
    const app = await launch({ port: 8817, headful: true });
    try {
      assert.ok((await app.playing()).auto);
      times.push((Date.now() - started) / 1000);
    } finally { await app.close(); }
  }
  assert.ok(Math.max(...times) < 10, times.join(', '));
  return times.map((t) => `${t.toFixed(1)}s`).join(', ');
});
done();
