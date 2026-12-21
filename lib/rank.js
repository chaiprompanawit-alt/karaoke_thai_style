// จัดอันดับ กรอง และเทียบชื่อเพลง (ฟังก์ชันล้วน ใช้ทั้งฝั่งเซิร์ฟเวอร์และหน้าเว็บ)

const KARAOKE = /คาราโอเกะ|คาราโอเกะ|karaoke/i;
const MEDLEY = /รวมเพลง|ต่อเนื่อง|non[\s-]?stop|medley|เมดเล่ย์/i;
const OFFICIAL_MV = /official\s*(mv|music\s*video|audio|lyric)|【[^】]*\bMV\b[^】]*】|\[\s*MV\s*\]|\(\s*MV\s*\)|official\s*ver|ver\.?\s*คอนเสิร์ต/i;
const DEMOTE = [
  /คีย์\s*(ผู้)?\s*หญิง/i,
  /ลดคีย์/i,
  /cover|คัฟเวอร์/i,
  /มีเสียงร้อง/,
];

export const MIN_SECONDS = 90;
export const MAX_SECONDS = 600;

export const cleanQuery = (q) => String(q ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);

export function karaokeQuery(q) {
  return KARAOKE.test(q) ? q : `คาราโอเกะ ${q}`;
}

export function isKaraoke(item) {
  return KARAOKE.test(item.title) || KARAOKE.test(item.channel || '');
}

export function isPlayableSong(item) {
  const d = Number(item.duration);
  if (!(d >= MIN_SECONDS && d <= MAX_SECONDS)) return false;
  return !MEDLEY.test(item.title);
}

function tier(item) {
  if (isKaraoke(item)) return 0;
  return OFFICIAL_MV.test(item.title) ? 2 : 1;
}

// พิมพ์คำพวกนี้มา คลิปที่มีคำนั้นขึ้นก่อน ไม่ได้พิมพ์มา คลิปที่มีคำนั้นลงล่าง
function penalty(item, query) {
  return DEMOTE.some((re) => re.test(item.title) !== re.test(query)) ? 1 : 0;
}

const queryWords = (query) => query.replace(KARAOKE, ' ').split(/\s+/).map(normalizeName).filter(Boolean);
const hasWords = (title, words) => words.every((w) => normalizeName(title).includes(w));

// ช่องที่ผู้ใช้ให้ขึ้นก่อน
const PREFERRED_CHANNEL = /^\s*gmm\s*karaoke\s*$/i;

// ช่อง GMM Karaoke ขึ้นต้นทุกคลิปด้วยการ์ตูนของค่าย 14 วินาที แล้วเป็นป้ายชื่อเพลงเงียบๆ
// วัดจาก 16 คลิป (21 ธ.ค. 2026) เสียงเพลงเริ่มเร็วสุดที่ 18.9 วินาที จึงข้ามแล้วไม่กินดนตรี
export const GMM_INTRO_SECONDS = 14;
export const introSeconds = (item) => (PREFERRED_CHANNEL.test(item?.channel || '') ? GMM_INTRO_SECONDS : 0);

// บอกว่าคลิปไหนเป็นเพลงที่พิมพ์ เพลงอื่นที่ YouTube แถมมาจะได้ไม่แซงเพราะเป็น GMM หรือวิวเยอะ
function songMatcher(items, query, artists) {
  const typed = DEMOTE.reduce((q, re) => q.replace(re, ' '), query);
  const words = queryWords(typed).filter((w) => !artists.has(w));
  if (!words.length) return () => true; // ไม่มีคำค้น หรือพิมพ์แค่ชื่อศิลปิน
  const top = items.find(isKaraoke);
  if (!top || hasWords(top.title, words)) return (it) => hasWords(it.title, words);
  // พิมพ์ไม่ครบหรือสะกดผิด เทียบกับอันดับแรกของ YouTube แทน
  return (it) => hasWords(it.title, words) || sameSong(top.title, it.title, artists);
}

// ลำดับ: คาราโอเกะ → ตรงแบบที่ต้องการ → เพลงที่พิมพ์ → GMM Karaoke → ยอดวิว → ลำดับของ YouTube
// ไม่ตัดคลิปเพราะชื่อไม่ตรงคำที่พิมพ์
export function rank(items, query = '', artists = new Set()) {
  const seen = new Set();
  const usable = items.filter((it) => {
    if (seen.has(it.id) || !isPlayableSong(it)) return false;
    seen.add(it.id);
    return true;
  });
  const matches = songMatcher(usable, query, artists);
  return usable
    .map((it, i) => ({
      it, i, t: tier(it), p: penalty(it, query), m: matches(it) ? 0 : 1,
      c: PREFERRED_CHANNEL.test(it.channel || '') ? 0 : 1, v: it.views || 0,
    }))
    // เพลงที่ไม่ตรงคำค้นคงลำดับของ YouTube ไว้
    .sort((a, b) => a.t - b.t || a.p - b.p || a.m - b.m || (a.m ? 0 : a.c - b.c || b.v - a.v) || a.i - b.i)
    .map((x) => x.it);
}

// ---- เพลงที่มีคนร้อง ใช้ตอนระบบเปิดเอง ----

const NO_VOCAL = /backing\s*track|off\s*vocal|instrumental|บรรเลง|ดนตรีเปล่า|midi|มิดี้|คอร์ด|\bchords?\b|สอน(เล่น|ร้อง|กีต้าร์|กีตาร์)|tutorial/i;
const NOT_A_SONG = /reaction|รีแอ[คก]|สัมภาษณ์|\binterview|เบื้องหลัง|behind the scenes|teaser|ทีเซอร์|trailer|ตัวอย่าง|พอดแคสต์|podcast|ข่าว|รีวิว|\breview|longplay|playlist|อัลบั้ม/i;
const SUNG_LATER = /cover|คัฟเวอร์|แสดงสด|\blive\b|คอนเสิร์ต|concert|รอบ\s*(blind|battle)/i;

export function isSung(item) {
  return !isKaraoke(item) && !NO_VOCAL.test(item.title) && !NOT_A_SONG.test(item.title);
}

// ลำดับ: ต้นฉบับทางการ → คลิปอื่น → คัฟเวอร์และแสดงสด ในกลุ่มเดียวกันใช้ลำดับของ YouTube
export function rankSung(items) {
  const seen = new Set();
  const order = (it) => (SUNG_LATER.test(it.title) ? 2 : OFFICIAL_MV.test(it.title) ? 0 : 1);
  return items
    .filter((it) => !seen.has(it.id) && seen.add(it.id) && isPlayableSong(it) && isSung(it))
    .map((it, i) => ({ it, i, o: order(it) }))
    .sort((a, b) => a.o - b.o || a.i - b.i)
    .map((x) => x.it);
}

// ชื่อคลิปคาราโอเกะ → คำค้นหาต้นฉบับของเพลงนั้น
export function songQuery(title) {
  return String(title).replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】|#\S+/g, ' ').replace(FILLER, ' ').replace(/[^\p{L}\p{M}\p{N}\s.&'-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

// ---- เทียบว่าเป็นเพลงเดียวกันไหม ----

const FILLER = /คาราโอเกะ|คาราโอเกะ|karaoke|official|original|audio|music\s*video|lyrics?|เนื้อเพลง|คอร์ด(ง่ายๆ)?|midi|มิดี้|cover(midi)?|คัฟเวอร์|คีย์\s*(ผู้)?\s*(หญิง|ชาย)|ลดคีย์|คีย์\s*[A-G][#b]?m?|key\s*[A-G][#b]?m?|capo\s*:?\s*\d*|เวอร์ชั่?น|version|ver\.|backing\s*track|off\s*vocal|ดนตรีสด|ดนตรีใหม่|ดนตรีแน่น|กีต้าร์โปร่ง|แสดงสด|\b4k\b|\bhd\b|\bmv\b|เพลง\s*:?/gi;

export function normalizeName(s) {
  return String(s).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

// คำที่อาจเป็นชื่อเพลงหรือศิลปินในชื่อคลิป
export function titleParts(title) {
  const cleaned = String(title)
    .normalize('NFC')
    .replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】|\{[^}]*\}/g, ' | ')
    .replace(/#\S+/g, ' ')
    .replace(FILLER, ' ')
    .replace(/\bby\b.*$/i, ' ')
    .replace(/\bno\.\s*\d+/gi, ' ');
  const parts = new Set();
  for (const segment of cleaned.split(/\s[-–—]\s|[-–—]\s|\s[-–—]|[|:_/•·,♬🎙🎼🔊]|\sl\s/u)) {
    const whole = normalizeName(segment);
    if (whole.length >= 2) parts.add(whole);
    for (const word of segment.split(/\s+/)) {
      const w = normalizeName(word);
      // คำโรมันสั้นๆ กับคำไทยสั้นๆ ไม่พอจะบอกว่าเป็นเพลงเดียวกัน
      if (/\p{Script=Thai}/u.test(w) && w.length >= 4) parts.add(w);
    }
  }
  return parts;
}

// ชื่อศิลปินที่รู้จัก ไม่เอามาตัดสินว่าเป็นเพลงเดียวกัน
// ไม่เดาศิลปินจากความถี่ เพราะชื่อเพลงที่มีหลายเวอร์ชันจะถูกนับเป็นศิลปินแล้วเปิดซ้ำ
// ถ้าไม่รู้จักศิลปินคนไหน ผลคือข้ามเพลงอื่นของเขาด้วย ซึ่งไม่เสียหาย
export function artistSet(known = []) {
  const set = new Set();
  for (const name of known) {
    set.add(normalizeName(name));
    for (const word of String(name).split(/\s+/)) set.add(normalizeName(word));
  }
  return set;
}

export function sameSong(a, b, artists = new Set()) {
  const pa = titleParts(a);
  const pb = titleParts(b);
  for (const p of pa) if (pb.has(p) && !artists.has(p)) return true;
  return false;
}

// คลิปสำรองของเพลงเดียวกัน ความยาวต้องใกล้กันด้วย
export function alternates(chosen, results, count = 3, known = [], query = '') {
  const artists = artistSet(known);
  // ถ้าคำที่พิมพ์มีชื่อเพลงอยู่ คลิปสำรองต้องมีคำนั้นด้วย กันได้เพลงอื่นของศิลปินเดียวกัน
  const words = queryWords(query);
  const strict = hasWords(chosen.title, words) ? words : [];
  return results
    .filter((r) => r.id !== chosen.id && Math.abs(r.duration - chosen.duration) <= 75 && hasWords(r.title, strict) && sameSong(chosen.title, r.title, artists))
    .slice(0, count);
}
