// รันเทสต์จริงทั้งหมด (ต้องต่อเน็ต) ไม่มีหน้าต่างขึ้นจอ
// ชุดที่ต้องใช้หน้าต่างจริงจะถูกข้าม ถ้าจะรันครบให้ใส่ KARAOKE_TEST_WINDOW=1
// key.js ไม่อยู่ในนี้ เพราะกดปุ่มระดับระบบ ปุ่มจะไปเข้าหน้าต่างที่เปิดอยู่ ให้รันแยกในจอจำลอง
// อย่ารันถี่ เพราะ YouTube อาจจำกัดการใช้งานชั่วคราว
// แต่ละชุดใช้พอร์ตของตัวเอง จึงรันพร้อมกันได้ จำกัด 4 ชุดเพื่อไม่ให้เครื่องอืดจนผลเพี้ยน
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const waiting = ['stall', 'problem-loop', 'problem-ytdlp', 'problem-offline-start', 'flow', 'auto', 'problems', 'queue', 'launcher', 'api', 'intro', 'recommend', 'home', 'power', 'party'];
const failed = [];
const skipped = [];
const running = new Set();
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => { for (const c of running) c.kill(); process.exit(1); });

function run(name) {
  return new Promise((resolve) => {
    const started = Date.now();
    let out = '';
    const child = spawn(process.execPath, [fileURLToPath(new URL(`${name}.js`, import.meta.url))], { timeout: 180000 });
    running.add(child);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => {
      running.delete(child);
      if (code !== 0) failed.push(name);
      else if (out.startsWith('ข้าม')) skipped.push(name);
      console.log(`\n== ${name} (${Math.round((Date.now() - started) / 1000)}s)\n${out.trim()}`);
      resolve();
    });
  });
}
for (const name of ['startup', 'cast']) await run(name); // วัดเวลาและความลื่นของภาพ จึงรันเดี่ยวก่อน
await Promise.all(Array.from({ length: 4 }, async () => { while (waiting.length) await run(waiting.shift()); }));
console.log(failed.length ? `\nชุดที่ไม่ผ่าน: ${failed.join(', ')}` : `\nผ่านทุกชุด${skipped.length ? `ที่รัน ข้าม: ${skipped.join(', ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
