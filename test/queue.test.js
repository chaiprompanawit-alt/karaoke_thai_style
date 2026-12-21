import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as Q from '../public/queue.js';
import { sameSong, artistSet, isSung } from '../lib/rank.js';

const song = (n, title = `เพลงที่${n} คาราโอเกะ`) => ({ id: String(n).padStart(11, 'x'), title, channel: 'ช่อง', duration: 240 });
const entry = (n, opts) => Q.makeEntry(song(n), opts);
const titles = (s) => s.queue.map((e) => e.id.replaceAll('x', ''));
const filled = (...ns) => ns.reduce((s, n) => Q.add(s, entry(n)), Q.emptyState());

test('จอง แทรก ลบ เลื่อน', () => {
  let s = filled(1, 2, 3);
  assert.deepEqual(titles(s), ['1', '2', '3']);
  s = Q.insertNext(s, entry(4));
  assert.deepEqual(titles(s), ['4', '1', '2', '3']);
  s = Q.remove(s, 1);
  assert.deepEqual(titles(s), ['4', '2', '3']);
  let at;
  [s, at] = Q.move(s, 2, -1);
  assert.deepEqual([titles(s), at], [['4', '3', '2'], 1]);
  [s, at] = Q.move(s, 0, -1);
  assert.deepEqual([titles(s), at], [['4', '3', '2'], 0]);
  [s, at] = Q.move(s, 2, 1);
  assert.equal(at, 2);
  assert.equal(new Set(s.queue.map((e) => e.uid)).size, 3);
});

test('เล่นทันที และจบเพลงแล้วเล่นถัดไป', () => {
  let s = Q.playNow(filled(1, 2, 3), 1);
  assert.equal(s.current.id, song(2).id);
  assert.deepEqual(titles(s), ['1', '3']);
  s = Q.advance(s, entry(9, { auto: true }));
  assert.equal(s.current.id, song(1).id, 'เพลงจองมาก่อนเพลงอัตโนมัติ');
  s = Q.advance(Q.advance(s), entry(9, { auto: true }));
  assert.ok(s.current.auto);
  assert.equal(Q.advance(s).current, null);
  assert.equal(s.history[0].id, song(9).id);
});

test('เพลงเสีย: ใช้คลิปสำรองตามลำดับ', () => {
  let s = Q.advance(Q.add(Q.emptyState(), Q.makeEntry(song(1), { alts: [song(2), song(3), song(4), song(5)] })));
  assert.equal(s.current.alts.length, 3, 'เก็บ 3 คลิป');
  s = Q.useAlternate(s);
  assert.equal(s.current.id, song(2).id);
  assert.equal(s.current.alts.length, 2);
  s = Q.useAlternate(Q.useAlternate(s));
  assert.equal(s.current.id, song(4).id);
  assert.equal(Q.useAlternate(s), s);
});

test('ประวัติไม่เกิน 50 เพลง', () => {
  let s = Q.emptyState();
  for (let n = 0; n < 70; n++) s = Q.advance(Q.add(s, entry(n)));
  assert.equal(s.history.length, 50);
});

const mixRows = readFileSync(new URL('../reference/mix-sung-sample.tsv', import.meta.url), 'utf8').trim().split('\n').map((l) => {
  const [id, duration, channel, title] = l.split('\t');
  return { id, duration: Number(duration), channel, title };
});
const seeds = JSON.parse(readFileSync(new URL('../data/seeds.json', import.meta.url)));
const opts = { knownArtists: seeds.artists };

test('เลือกเพลงอัตโนมัติจาก mix จริง: ไม่ซ้ำ id ไม่ซ้ำชื่อเพลง', () => {
  const history = [];
  let pick;
  while ((pick = Q.pickAuto(mixRows, history, opts))) history.unshift(pick);
  assert.equal(history.length, mixRows.length, 'LOSO หลายเพลงต้องไม่ถูกนับว่าซ้ำกันเพราะศิลปินเดียวกัน');
  const artists = artistSet(seeds.artists);
  for (let i = 0; i < history.length; i++) {
    assert.ok(isSung(history[i]));
    for (let j = i + 1; j < history.length; j++) {
      assert.notEqual(history[i].id, history[j].id);
      assert.ok(!sameSong(history[i].title, history[j].title, artists), `${history[i].title} / ${history[j].title}`);
    }
  }
});

test('ข้ามเพลงตั้งต้น id ซ้ำ และเพลงเดิมคนละเวอร์ชัน', () => {
  const history = [{ id: 'dqC_UuURbLs', title: 'ทะเลใจ คาราโอเกะ' }];
  const list = [
    { id: 'dqC_UuURbLs', title: 'ทะเลใจ คาราโอเกะ', channel: 'NJ', duration: 264 },
    { id: '8x6w1BjHAqY', title: 'คาราบาว - ทะเลใจ [Official Karaoke]', channel: 'Carabao Official', duration: 269 },
    { id: 'nQCffNfwxpg', title: 'คาราบาว - ทะเลใจ  [Official Audio]', channel: 'Carabao Official', duration: 262 },
    { id: 'aaaaaaaaaaa', title: 'วณิพก คาราโอเกะ', channel: 'Oke Online', duration: 262 },
    { id: '1PYJ7XvFKcQ', title: 'พงษ์สิทธิ์ คำภีร์ - ตลอดเวลา [Official MV]', channel: 'WARNER', duration: 235 },
  ];
  assert.equal(Q.pickAuto(list, history, opts).id, '1PYJ7XvFKcQ');
  assert.equal(Q.pickAuto(list.slice(0, 4), history, opts), null);
  assert.equal(Q.pickAuto(list, history, { ...opts, avoid: [list[4]] }), null, 'ไม่เลือกเพลงที่จองอยู่');
});
