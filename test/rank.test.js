import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rank, isKaraoke, sameSong, artistSet, alternates, normalizeName, rankSung, songQuery, introSeconds } from '../lib/rank.js';

export function tsv(name, withQuery) {
  return readFileSync(new URL(`../reference/${name}`, import.meta.url), 'utf8')
    .split('\n').filter((l) => l && !l.startsWith('query\t'))
    .map((line) => {
      const c = line.split('\t');
      return withQuery
        ? { query: c[0], id: c[1], duration: Number(c[2]), views: Number(c[3]), channel: c[4], title: c[5] }
        : { id: c[0], duration: Number(c[1]), channel: c[2], title: c[3] };
    });
}

const samples = tsv('search-samples.tsv', true);
const queries = [...new Set(samples.map((s) => s.query))];
const ranked = (q) => rank(samples.filter((s) => s.query === q), q);
const ids = (q) => ranked(q).map((r) => r.id);
const seeds = JSON.parse(readFileSync(new URL('../data/seeds.json', import.meta.url)));

test('ทั้ง 8 คำ อันดับ 1 เป็นคาราโอเกะของเพลงที่พิมพ์', () => {
  const expected = {
    'ทะเลใจ': 'ทะเลใจ', 'ใจสั่งมา': 'ใจสั่งมา', 'ล่องเรือหารัก': 'ล่องเรือหารัก',
    'ขอใจแลกเบอร์โทร': 'ขอใจเธอแลกเบอร์โทร', 'แพ้ใจ ใหม่': 'แพ้ใจ', 'loso ซมซาน': 'ซมซาน',
    'คุกกี้เสี่ยงทาย': 'คุกกี้เสี่ยงทาย', 'สาวเลยยังรอ': 'สาวเลยยังรอ',
  };
  assert.equal(queries.length, 8);
  for (const q of queries) {
    const first = ranked(q)[0];
    assert.ok(isKaraoke(first), `${q}: ${first.title}`);
    assert.ok(first.title.includes(expected[q]), `${q}: ${first.title}`);
  }
});

test('ตัดคลิปรวมเพลงและคลิปยาวเกิน', () => {
  const got = ids('แพ้ใจ ใหม่');
  assert.ok(!got.includes('v9zkN72_SxY'), 'รวมเพลง');
  assert.ok(!got.includes('MmtywWDTh_Y'), '3 รอบ 693 วินาที');
  assert.deepEqual(rank([{ id: 'a'.repeat(11), title: 'x คาราโอเกะ', duration: 60, channel: '' }], 'x'), []);
  assert.deepEqual(rank([{ id: 'b'.repeat(11), title: 'คาราโอเกะ nonstop', duration: 300, channel: '' }], 'x'), []);
});

test('MV และ Official Audio อยู่ท้าย', () => {
  for (const [q, id] of [['ทะเลใจ', 'nQCffNfwxpg'], ['แพ้ใจ ใหม่', '3fR09DsFByk']]) {
    const list = ranked(q);
    const at = list.findIndex((r) => r.id === id);
    assert.ok(at >= 0);
    assert.ok(list.slice(at).every((r) => !isKaraoke(r)), `${q}: มีคาราโอเกะอยู่ใต้ MV`);
  }
});

test('ไม่ตัดคลิปเพราะชื่อไม่ตรงคำที่พิมพ์', () => {
  assert.ok(ids('ขอใจแลกเบอร์โทร').includes('YcXqsy2vBmg'));
});

test('คีย์ผู้หญิง ลดคีย์ cover ลดอันดับ เว้นแต่พิมพ์มา', () => {
  for (const [q, id] of [['ล่องเรือหารัก', 'FSvPsM9yIb4'], ['ใจสั่งมา', 'z2IP3vwbrAE'], ['ใจสั่งมา', 'ZvtOrWBe1Fk']]) {
    const list = ranked(q);
    const at = list.findIndex((r) => r.id === id);
    const before = samples.filter((s) => s.query === q).findIndex((r) => r.id === id);
    assert.ok(at > before, `${id} ${before} -> ${at}`);
  }
  const typed = rank(samples.filter((s) => s.query === 'ใจสั่งมา'), 'ใจสั่งมา คีย์ผู้หญิง').map((r) => r.id);
  assert.deepEqual(typed.slice(0, 3), ['ZvtOrWBe1Fk', 'z2IP3vwbrAE', 'LXmfaGtnM98'], 'คีย์ผู้หญิงทั้งหมดขึ้นก่อน เรียงตามวิว');
});

test('GMM Karaoke ขึ้นก่อน แต่ต้องเป็นเพลงที่พิมพ์', () => {
  const known = artistSet(seeds.artists);
  const of = (q, query = q) => rank(samples.filter((s) => s.query === q), query, known);
  for (const q of ['ใจสั่งมา', 'ล่องเรือหารัก', 'ขอใจแลกเบอร์โทร', 'แพ้ใจ ใหม่', 'loso ซมซาน']) assert.equal(of(q)[0].channel, 'GMM Karaoke', q);
  assert.equal(of('ล่องเรือหารัก')[0].id, 's3NEu9YUzsY', 'เดิม YouTube ให้อันดับ 2');
  const other = { id: 'o'.repeat(11), title: 'คาราโอเกะ ซมซาน (Som-Sarn) - LOSO', channel: 'GMM Karaoke', duration: 300 };
  const song = samples.filter((s) => s.query === 'ทะเลใจ');
  assert.equal(rank([...song, other], 'ทะเลใจ', known)[0].id, song[0].id, 'GMM คนละเพลงต้องไม่แซง');
  assert.equal(rank([song[0], other], 'loso', known)[0].id, other.id, 'พิมพ์แค่ศิลปิน');
  assert.equal(rank([song[0], other])[0].id, other.id, 'เพลงอัตโนมัติ');
  assert.notEqual(of('ใจสั่งมา', 'ใจสั่งมา คีย์ผู้หญิง')[0].channel, 'GMM Karaoke');
});

test('รองจาก GMM เรียงตามยอดวิว เพลงอื่นที่วิวเยอะกว่าไม่แซง', () => {
  const known = artistSet(seeds.artists);
  for (const q of queries) {
    const list = rank(samples.filter((s) => s.query === q), q, known);
    assert.ok(isKaraoke(list[0]), q);
  }
  const sea = samples.filter((s) => s.query === 'ทะเลใจ');
  const hit = { id: 'h'.repeat(11), title: 'วณิพก คาราโอเกะ', channel: 'อื่น', duration: 260, views: 9e9 };
  const got = rank([...sea, hit], 'ทะเลใจ', known);
  const songs = got.filter((r) => isKaraoke(r) && r.id !== hit.id);
  assert.deepEqual(songs.map((r) => r.views), songs.map((r) => r.views).sort((a, b) => b - a));
  assert.ok(got.indexOf(hit) > got.indexOf(songs.at(-1)));
  const boat = rank(samples.filter((s) => s.query === 'ล่องเรือหารัก'), 'ล่องเรือหารัก', known);
  assert.deepEqual(boat.slice(0, 2).map((r) => r.id), ['s3NEu9YUzsY', 'sWnAGhskvho'], 'GMM 1.4 แสนวิวก่อน แล้วค่อย 5 ล้านวิว');
});

test('เพลงอื่นของศิลปินที่ไม่รู้จัก ไม่แซงและไม่เป็นคลิปสำรอง', () => {
  const clip = (c, title, channel) => ({ id: c.repeat(11), title, channel, duration: 260 });
  const a = clip('a', 'คาราโอเกะ คนมีเสน่ห์ (Kon) - ป้าง นครินทร์ [ Original Karaoke ]', 'GMM Karaoke');
  const b = clip('b', 'คนมีเสน่ห์ [Karaoke]', 'ช่องอื่น');
  const c = clip('c', 'คาราโอเกะ คิดอะไรอยู่ (Kid) - ป้าง นครินทร์ [ Original Karaoke ]', 'GMM Karaoke');
  const v = clip('v', 'คาราโอเกะ คนมีเสน่ห์ - ป้าง [ มีเสียงร้อง ]', 'GMM Karaoke');
  const list = rank([v, b, c, a], 'คนมีเสน่ห์', artistSet(seeds.artists));
  assert.deepEqual(list.map((x) => x.id[0]), ['a', 'b', 'c', 'v']);
  assert.deepEqual(alternates(a, list, 3, seeds.artists, 'คนมีเสน่ห์').map((x) => x.id[0]), ['b', 'v']);
});

test('เพลงเดียวกันคนละเวอร์ชัน', () => {
  const artists = artistSet(seeds.artists);
  const a = 'ทะเลใจ คาราโอเกะ';
  for (const b of ['คาราบาว - ทะเลใจ [Official Karaoke]', 'ทะเลใจ - คาราบาว | คาราโอเกะ | BY Popnice |', 'ทะเลใจ คาราโอเกะ คาราบาว Carabao #คาราโอเกะ', 'ทะเลใจ - คาราบาว ( MIDI คาราโอเกะ คอร์ดง่ายๆ )  คีย์ E  Capo : 4  เล่น C']) {
    assert.ok(sameSong(a, b, artists), b);
  }
  assert.ok(!sameSong('คาราโอเกะ ใจสั่งมา (Jai-Sung-Mah) - LOSO [ Original Karaoke ]', 'คาราโอเกะ ซมซาน (Som-Sarn) - LOSO [ Original Karaoke ]', artists));
  assert.ok(!sameSong('คาราบาว - ทะเลใจ [Official Karaoke]', 'คาราบาว - วณิพก คาราโอเกะ', artists));
  assert.ok(!sameSong(a, 'ตลอดเวลา คาราโอเกะ', artists));
});

test('คลิปสำรองต้องเป็นเพลงเดียวกัน ไม่เกิน 3', () => {
  for (const q of queries) {
    const list = ranked(q);
    const alts = alternates(list[0], list, 3, seeds.artists);
    assert.ok(alts.length >= 1 && alts.length <= 3, `${q}: ${alts.length}`);
    for (const alt of alts) {
      assert.notEqual(alt.id, list[0].id);
      const key = q === 'loso ซมซาน' ? 'ซมซาน' : q === 'แพ้ใจ ใหม่' ? 'แพ้ใจ' : q === 'ขอใจแลกเบอร์โทร' ? 'แลกเบอร์โทร' : q;
      assert.ok(normalizeName(alt.title).includes(normalizeName(key)), `${q} -> ${alt.title}`);
    }
  }
});

test('เพลงที่ระบบเปิดเอง: เอาเฉพาะที่มีคนร้อง ต้นฉบับทางการขึ้นก่อน', () => {
  const it = (title, channel = 'ช่อง', duration = 240) => ({ id: title.slice(0, 11), title, channel, duration });
  const got = rankSung([
    it('แพ้ใจ cover by นักร้องคนหนึ่ง'), it('แพ้ใจ คาราโอเกะ'), it('ซมซาน - LOSO', 'GMM Karaoke'), it('แสงสุดท้าย', 'bodyslam'),
    it('ใจสั่งมา backing track'), it('คุยข่าวบันเทิง'), it('คนล่าฝัน (Official Music Video)'), it('อัลบั้ม ขี้เมา [Official Longplay]', 'x', 500), it('มหาลัย Official MV', 'x', 900),
  ]).map((x) => x.title);
  assert.deepEqual(got, ['คนล่าฝัน (Official Music Video)', 'แสงสุดท้าย', 'แพ้ใจ cover by นักร้องคนหนึ่ง']);
});

test('คำค้นหาต้นฉบับจากชื่อคลิปคาราโอเกะ', () => {
  assert.equal(songQuery('คาราโอเกะ ใจสั่งมา (Jai-Sung-Mah) - LOSO [ Original Karaoke ]'), 'ใจสั่งมา - LOSO');
  assert.equal(songQuery('♬ใจรัก สุชาติ ชวางกูร #karaoke #คาราโอเกะ'), 'ใจรัก สุชาติ ชวางกูร');
});

test('ข้ามอินโทรเฉพาะช่อง GMM Karaoke', () => {
  assert.equal(introSeconds({ channel: 'GMM Karaoke' }), 14);
  for (const channel of ['GMM GRAMMY OFFICIAL', 'NJ MUSIC', 'GMM Karaoke แฟนคลับ', '', undefined]) assert.equal(introSeconds({ channel }), 0);
});
