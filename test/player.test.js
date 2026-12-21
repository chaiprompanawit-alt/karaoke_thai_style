import test from 'node:test';
import assert from 'node:assert/strict';
import { decideFailure, createStallTimer } from '../public/player.js';

const base = { retried: false, alternatesLeft: 3, failedSongs: 0 };

test('ตารางปัญหา', () => {
  for (const code of [100, 101, 150]) assert.equal(decideFailure({ ...base, code }), 'alternate');
  for (const code of [2, 5]) {
    assert.equal(decideFailure({ ...base, code }), 'retry');
    assert.equal(decideFailure({ ...base, code, retried: true }), 'alternate');
  }
  assert.equal(decideFailure({ ...base, code: 153 }), 'fatal');
  assert.equal(decideFailure({ ...base, code: 'stall' }), 'alternate');
  assert.equal(decideFailure({ ...base, code: 100, alternatesLeft: 0 }), 'skip');
  assert.equal(decideFailure({ ...base, code: 100, alternatesLeft: 0, failedSongs: 2 }), 'offline');
  assert.equal(decideFailure({ ...base, code: 'stall', online: false }), 'offline');
});

test('ค้างเกิน 45 วินาที', () => {
  const t = createStallTimer();
  const tick = (o) => t.tick({ expected: true, state: 3, time: 0, ...o });
  for (let i = 0; i < 45; i++) assert.equal(tick(), false);
  assert.equal(tick(), true);
});

test('ไม่นับตอนกดหยุด ตอนเล่น หรือตอนเวลายังเดิน', () => {
  const t = createStallTimer();
  for (let i = 0; i < 200; i++) {
    assert.equal(t.tick({ expected: false, state: 2, time: 10 }), false);
  }
  for (let i = 0; i < 200; i++) assert.equal(t.tick({ expected: true, state: 1, time: i }), false);
  for (let i = 0; i < 200; i++) assert.equal(t.tick({ expected: true, state: -1, time: i + 1 }), false);
});
