import test from 'node:test';
import assert from 'node:assert/strict';
import { PitchShifter } from '../extension/key-worklet.js';

const RATE = 48000;
function run(semitones, wave, seconds = 3) {
  const shifter = new PitchShifter(RATE);
  shifter.ratio = 2 ** (semitones / 12);
  const out = new Float32Array(RATE * seconds);
  let worst = 0;
  for (let at = 0; at + 128 <= out.length; at += 128) {
    const block = Float32Array.from({ length: 128 }, (_, i) => wave((at + i) / RATE));
    const o = [new Float32Array(128), new Float32Array(128)];
    shifter.process([block, block], o);
    out.set(o[0], at);
    worst = Math.max(worst, shifter.delay);
  }
  return { out: out.subarray(RATE / 2), delayMs: (worst / RATE) * 1000 };
}
// กำลังของความถี่หนึ่ง (Goertzel)
function power(x, hz) {
  const k = 2 * Math.cos((2 * Math.PI * hz) / RATE);
  let a = 0, b = 0;
  for (const v of x) [a, b] = [v + k * a - b, a];
  return (a * a + b * b - k * a * b) / (x.length / 2) ** 2;
}
// วัดช่วง 0.5 วินาที ช่องความถี่จะกว้าง 2 Hz มากกว่าระยะที่ไล่วัด
function peak(x, from, to) {
  x = x.subarray(-RATE / 2);
  let top = 0, at = 0;
  for (let hz = from; hz <= to; hz += 0.5) { const p = power(x, hz); if (p > top) { top = p; at = hz; } }
  return { hz: at, power: top };
}
const sine = (hz) => (t) => 0.5 * Math.sin(2 * Math.PI * hz * t);

for (const n of [-6, -4, -2, -1, 1, 2, 4, 6]) {
  test(`คีย์ ${n}: ความถี่ถูก เสียงเดิมหาย เสียงช้าไม่เกิน 70 ms`, () => {
    const { out, delayMs } = run(n, sine(440));
    const want = 440 * 2 ** (n / 12);
    const got = peak(out, 280, 680);
    assert.ok(Math.abs(got.hz - want) <= 2, `${got.hz} ควรเป็น ${want}`);
    assert.ok(got.power > 0.2, `ดังพอ ${got.power}`); // เต็มคือ 0.25
    assert.ok(power(out, 440) < got.power / 1000, 'ไม่มีคีย์เดิมปน');
    assert.ok(delayMs <= 70, `${delayMs}`);
  });
}

test('คอร์ดกับเบสยังดังครบ ไม่มีรอยสะดุด', () => {
  const notes = [55, 220, 277.18, 329.63];
  for (const n of [-4, 3]) {
    const { out } = run(n, (t) => notes.reduce((s, hz) => s + 0.15 * Math.sin(2 * Math.PI * hz * t), 0));
    for (const hz of notes) {
      const want = hz * 2 ** (n / 12);
      assert.ok(peak(out, want - 3, want + 3).power > 0.0225 * 0.3, `คีย์ ${n} โน้ต ${hz}`);
    }
    // คลื่นสูงสุดในเสียงนี้ราว 440 Hz ค่าต่อค่าจึงห่างกันได้น้อย ถ้ากระโดดคือเสียงแป๊ก
    let step = 0;
    for (let i = 1; i < out.length; i++) step = Math.max(step, Math.abs(out[i] - out[i - 1]));
    assert.ok(step < 0.03, `กระโดด ${step}`);
  }
});

test('เปลี่ยนคีย์กลางเพลงแล้วเสียงไม่ขาด', () => {
  const s = new PitchShifter(RATE);
  let at = 0, quiet = 0;
  for (const n of [2, -3, 6, -6, 1]) {
    s.ratio = 2 ** (n / 12);
    for (let b = 0; b < 400; b++, at += 128) {
      const block = Float32Array.from({ length: 128 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * (at + i)) / RATE));
      const o = [new Float32Array(128), new Float32Array(128)];
      s.process([block, block], o);
      if (at > RATE / 10 && Math.max(...o[0].map(Math.abs)) < 0.2) quiet += 1;
    }
  }
  assert.equal(quiet, 0);
});

const { createKey, keyText } = await import('../public/key.js');
function setup({ fail = false } = {}) {
  const log = [];
  let tv = null;
  const key = createKey({
    tv: () => tv,
    onChange: () => {},
    onError: () => log.push('error'),
    extension: async (n) => { if (fail) throw new Error('x'); log.push(`pc ${n}`); },
  });
  return { key, log, tv: (on) => { tv = on ? async (n) => log.push(`tv ${n}`) : null; } };
}
test('คีย์หยุดที่ ±6 และเพลงใหม่กลับเป็นปกติ', async () => {
  const { key, log } = setup();
  for (let i = 0; i < 9; i++) await key.step(1);
  assert.equal(key.semis, 6);
  await key.reset();
  assert.equal(key.semis, 0);
  assert.equal(log.at(-1), 'pc 0');
  assert.deepEqual([keyText(2), keyText(-3), keyText(0)], ['คีย์ +2', 'คีย์ −3', 'คีย์ปกติ']);
});
test('เริ่มและเลิกแชร์ทีวี เสียงย้ายที่ ไม่ออกสองทาง', async () => {
  const { key, log, tv } = setup();
  await key.step(1);
  tv(true); await key.reroute();
  tv(false); await key.reroute();
  assert.deepEqual(log, ['pc 1', 'pc 0', 'tv 1', 'pc 1']);
});
test('ปรับไม่สำเร็จ กลับเป็นคีย์ปกติและบอกผู้ใช้', async () => {
  const { key, log } = setup({ fail: true });
  await key.step(1);
  assert.equal(key.semis, 0);
  assert.deepEqual(log, ['error']);
});
