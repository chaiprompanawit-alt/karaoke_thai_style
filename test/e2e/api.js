import { spawn } from 'node:child_process';
import http from 'node:http';
import { root, waitFor, check, done, assert } from './lib.js';

const PORT = 8801;
const base = `http://localhost:${PORT}`;
const server = spawn(process.execPath, [decodeURIComponent(new URL('server.js', root).pathname)], { env: { ...process.env, KARAOKE_PORT: String(PORT) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
await waitFor('เซิร์ฟเวอร์', async () => (await fetch(`${base}/api/health`)).ok);

const get = async (path) => {
  const t = performance.now();
  const res = await fetch(base + path);
  const body = await res.json();
  return { status: res.status, body, ms: performance.now() - t };
};
const search = (q) => get(`/api/search?q=${encodeURIComponent(q)}`);

await check('ค้น ทะเลใจ ใน 4 วินาที เรียกซ้ำใน 50 ms', async () => {
  const a = await search('ทะเลใจ');
  const b = await search('ทะเลใจ');
  assert.equal(a.status, 200);
  assert.ok(a.body.results[0].title.includes('ทะเลใจ'));
  assert.ok(a.ms < 4000, `${a.ms}`);
  assert.ok(b.ms < 50, `${b.ms}`);
  return `ครั้งแรก ${Math.round(a.ms)} ms ซ้ำ ${b.ms.toFixed(1)} ms อันดับ 1 "${a.body.results[0].title}"`;
});

await check('คำค้นแปลกๆ ไม่ทำให้เซิร์ฟเวอร์ล้ม', async () => {
  const got = [];
  for (const q of ['"; ls', '--help', '$(touch /tmp/x)', '🎤🎶', '', '   ', 'a'.repeat(500), '\u0000\n']) {
    const r = await search(q);
    assert.ok([200, 502].includes(r.status), `${q}: ${r.status}`);
    got.push(r.status);
  }
  assert.equal((await get('/api/health')).status, 200);
  return got.join(',');
});

await check('คำแนะนำขณะพิมพ์ "ทะเล"', async () => {
  const r = await get(`/api/suggest?q=${encodeURIComponent('ทะเล')}`);
  assert.ok(r.body.suggestions.includes('ทะเลใจ'));
  return r.body.suggestions.slice(0, 3).join(', ');
});

await check('mix ของจริง', async () => {
  const r = await get('/api/mix?id=dqC_UuURbLs');
  assert.ok(r.body.results.length >= 5);
  assert.equal(new Set(r.body.results.map((x) => x.id)).size, r.body.results.length);
  assert.ok(!r.body.results.some((x) => x.id === 'dqC_UuURbLs'));
  return `${r.body.results.length} รายการ ไม่ซ้ำ id`;
});

await check('ปฏิเสธ id ผิดรูป ไฟล์นอกรายการ และ Host แปลก', async () => {
  assert.equal((await get('/api/mix?id=../../etc')).status, 400);
  assert.equal((await fetch(`${base}/server.js`)).status, 404);
  assert.equal((await fetch(`${base}/../../../etc/passwd`)).status, 404);
  const status = await new Promise((res) => http.get({ host: '127.0.0.1', port: PORT, path: '/', headers: { host: 'evil.example' } }, (r) => res(r.statusCode)));
  assert.equal(status, 403);
});
done();
