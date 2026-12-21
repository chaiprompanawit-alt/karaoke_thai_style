import test from 'node:test';
import assert from 'node:assert/strict';
import { createTiming, recommend, SHOW_SECONDS } from '../public/recommend.js';
import { isKaraoke } from '../lib/rank.js';

const clip = (c, title, channel = 'ช่อง') => ({ id: c.repeat(11), title, channel, duration: 240 });

test('การ์ดขึ้นช่วงกลางเพลง แล้วหายเอง เริ่มเพลงใหม่ขึ้นได้อีก', () => {
  const t = createTiming();
  const at = (time, ready = true) => t.tick({ time, duration: 200, ready });
  assert.deepEqual(at(10), { fetch: false, show: false });
  assert.deepEqual(at(50), { fetch: true, show: false });
  assert.equal(at(90).show, true);
  assert.equal(at(90 + SHOW_SECONDS - 1).show, true);
  assert.equal(at(90 + SHOW_SECONDS).show, false);
  assert.equal(at(5).show, false);
  assert.equal(at(95).show, true);
});

test('หาเสร็จช้าขึ้นทีหลังได้ แต่ไม่ขึ้นตอนใกล้จบ และไม่พังตอนยังไม่รู้ความยาว', () => {
  const t = createTiming();
  assert.equal(t.tick({ time: 100, duration: 200, ready: false }).show, false);
  assert.equal(t.tick({ time: 110, duration: 200, ready: true }).show, true);
  t.reset();
  assert.equal(t.tick({ time: 160, duration: 200, ready: true }).show, false);
  assert.equal(t.tick({ time: 0, duration: 0, ready: true }).show, false);
});

test('เปลี่ยนต้นฉบับเป็นคาราโอเกะ ไม่ซ้ำ ไม่เอาเพลงในคิว ครบ 3', async () => {
  const mix = [
    clip('a', 'เพลงในคิว'), clip('b', 'แสงสุดท้าย', 'bodyslam'), clip('c', 'แสงสุดท้าย (Official MV)', 'bodyslam'),
    clip('d', 'หาไม่เจอ'), clip('e', 'ฤดูร้อน'), clip('f', 'คาราโอเกะ ซมซาน - LOSO'), clip('g', 'ใจเหลือเหลือ'),
  ];
  const asked = [];
  const search = async (q) => {
    asked.push(q);
    if (q === 'หาไม่เจอ') return [clip('x', 'เพลงอื่นไปเลย คาราโอเกะ')];
    if (q.includes('ซมซาน')) throw new Error('ค้นไม่ได้');
    return [clip(q === 'ฤดูร้อน' ? 'E' : q === 'แสงสุดท้าย' ? 'B' : 'G', `คาราโอเกะ ${q}`)];
  };
  const got = await recommend(mix, [clip('q', 'เพลงในคิว คาราโอเกะ')], search, ['loso', 'bodyslam']);
  assert.deepEqual(got.map((c) => c.id[0]), ['B', 'E', 'f']);
  assert.ok(got.every(isKaraoke));
  assert.ok(!asked.includes('เพลงในคิว'));
});
