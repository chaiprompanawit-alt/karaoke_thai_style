// รันเทสต์จริงทั้งหมด (ต้องต่อเน็ต) หน้าต่าง Chrome เล็กๆ จะเด้งขึ้นมาแบบปิดเสียง
// แต่ละชุดใช้พอร์ตของตัวเอง จึงรันพร้อมกันได้ จำกัด 4 ชุดเพื่อไม่ให้เครื่องอืดจนผลเพี้ยน
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const waiting = ['stall', 'problem-loop', 'problem-ytdlp', 'problem-offline-start', 'flow', 'auto', 'problems', 'queue', 'launcher', 'api', 'intro'];
const failed = [];

function run(name) {
  return new Promise((resolve) => {
    const started = Date.now();
    let out = '';
    const child = spawn(process.execPath, [fileURLToPath(new URL(`${name}.js`, import.meta.url))], { timeout: 180000 });
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => {
      if (code !== 0) failed.push(name);
      console.log(`\n== ${name} (${Math.round((Date.now() - started) / 1000)}s)\n${out.trim()}`);
      resolve();
    });
  });
}
for (const name of ['startup', 'cast']) await run(name); // วัดเวลาและความลื่นของภาพ จึงรันเดี่ยวก่อน
await Promise.all(Array.from({ length: 4 }, async () => { while (waiting.length) await run(waiting.shift()); }));
console.log(failed.length ? `\nชุดที่ไม่ผ่าน: ${failed.join(', ')}` : '\nผ่านทุกชุด');
process.exit(failed.length ? 1 : 0);
