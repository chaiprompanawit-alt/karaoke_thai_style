import test from 'node:test';
import assert from 'node:assert/strict';
import { makeScore, splitSinger } from '../public/party.js';
import { add, emptyState, makeEntry, playNow, useAlternate } from '../public/queue.js';

test('แยกชื่อคนร้องออกจากชื่อเพลง', () => {
  const cases = {
    'ทะเลใจ @ต้น': ['ทะเลใจ', 'ต้น'], 'ทะเลใจ /ต้น': ['ทะเลใจ', 'ต้น'], 'ทะเลใจ@ต้น ': ['ทะเลใจ', 'ต้น'], 'ใจสั่งมา loso /พี่ ต้น': ['ใจสั่งมา loso', 'พี่ ต้น'],
    'ทะเลใจ /': ['ทะเลใจ', ''], 'ทะเลใจ @': ['ทะเลใจ', ''], '/ต้น': ['', 'ต้น'], 'AC/DC': ['AC/DC', ''], 'รักเธอ / ลาก่อน': ['รักเธอ / ลาก่อน', ''], 'AC/DC /ต้น': ['AC/DC', 'ต้น'], '  ': ['', ''],
  };
  for (const [text, [q, singer]] of Object.entries(cases)) assert.deepEqual(splitSinger(text), { q, singer }, text);
});

test('ชื่อคนร้องติดไปกับเพลง แม้ใช้คลิปสำรอง', () => {
  const item = { id: 'a', title: 'ก', channel: 'x', duration: 200 };
  let s = playNow(add(emptyState(), makeEntry(item, { alts: [{ ...item, id: 'b' }], singer: 'ต้น' })), 0);
  s = useAlternate(s);
  assert.deepEqual([s.current.id, s.current.singer], ['b', 'ต้น']);
  assert.ok(!('singer' in makeEntry(item)));
});

test('คะแนนอยู่ใน 80–100 และมีคำแซวเสมอ', () => {
  for (let i = 0; i < 100; i++) {
    const { score, remark } = makeScore(() => i / 100);
    assert.ok(score >= 80 && score <= 100 && remark, `${score}`);
  }
});
