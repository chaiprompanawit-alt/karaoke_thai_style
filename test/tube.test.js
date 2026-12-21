import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientVersion, createTube, parseMix, parseSearch, seconds } from '../public/tube.js';
import { qrSvg } from '../public/tv-remote.js';

// ตัดมาจากคำตอบจริงของ YouTube (21 ธ.ค. 2026)
const sample = JSON.parse(readFileSync(new URL('../reference/tube-sample.json', import.meta.url)));

test('อ่านผลค้นจริงได้ครบทุกช่อง', () => {
  const items = parseSearch(sample.search);
  assert.equal(items.length, 15);
  for (const it of items) {
    assert.match(it.id, /^[\w-]{11}$/);
    assert.ok(it.title && it.channel && it.views > 0, JSON.stringify(it));
  }
  assert.ok(items.filter((it) => it.duration > 90).length >= 10);
});
test('อ่านเพลงต่อเนื่องจริงได้', () => {
  const items = parseMix(sample.mix);
  assert.ok(items.length >= 20);
  assert.ok(items.every((it) => it.title && it.channel && it.duration > 0));
});
test('ข้อมูลเปลี่ยนรูปหรือว่าง ต้องไม่พัง', () => {
  assert.deepEqual(parseSearch(null), []);
  assert.deepEqual(parseSearch({ a: [{ videoRenderer: null }, { videoRenderer: { videoId: 'สั้น' } }] }), []);
});
test('ความยาวเพลง', () => {
  assert.equal(seconds('4:24'), 264);
  assert.equal(seconds('1:02:03'), 3723);
  assert.equal(seconds('LIVE'), 0);
  assert.equal(seconds(''), 0);
});
test('เลขรุ่นไม่ย้อนไปเก่า แม้นาฬิกาทีวียังไม่ตั้ง', () => {
  assert.equal(clientVersion(0), '2.20261120.00.00');
  assert.equal(clientVersion(Date.UTC(2027, 5, 30)), '2.20270531.00.00');
});
test('ค้นซ้ำไม่ยิง YouTube ใหม่ ค้นล้มเหลวแล้วลองใหม่ได้', async (t) => {
  let calls = 0;
  let ok = false;
  t.mock.method(globalThis, 'fetch', async () => { calls += 1; return { ok, status: 502, json: async () => sample.search }; });
  const tube = createTube(() => []);
  const path = `/api/search?q=${encodeURIComponent('ทะเลใจ')}`;
  await assert.rejects(tube(path));
  ok = true;
  const first = await tube(path);
  assert.ok(first.results.length > 5);
  assert.deepEqual(await tube(path), first);
  assert.equal(calls, 2);
});
test('คิวอาร์เป็น SVG มีขอบขาว', () => {
  assert.match(qrSvg('http://192.168.1.10:8787/#1234'), /^<svg viewBox="-4 -4 \d+ \d+".*<\/svg>$/);
});
