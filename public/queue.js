// ตรรกะคิวและการเลือกเพลงถัดไป (ฟังก์ชันล้วน คืนสถานะใหม่เสมอ)
import { rankSung, sameSong, artistSet } from '../lib/rank.js';

export const HISTORY_MAX = 50;

export const emptyState = () => ({ queue: [], current: null, history: [], seq: 0 });

export function makeEntry(item, { auto = false, alts = [], singer = '' } = {}) {
  const pick = ({ id, title, channel, duration }) => ({ id, title, channel, duration });
  return { ...pick(item), alts: alts.slice(0, 3).map(pick), auto, ...(singer ? { singer } : {}) };
}

function stamp(state, entry) {
  const seq = state.seq + 1;
  return [{ ...entry, uid: seq }, seq];
}

export function add(state, entry) {
  const [e, seq] = stamp(state, entry);
  return { ...state, seq, queue: [...state.queue, e] };
}

export function insertNext(state, entry) {
  const [e, seq] = stamp(state, entry);
  return { ...state, seq, queue: [e, ...state.queue] };
}

export function remove(state, index) {
  return { ...state, queue: state.queue.filter((_, i) => i !== index) };
}

// คืน [สถานะใหม่, ตำแหน่งใหม่ของเพลงที่เลือก]
export function move(state, index, delta) {
  const to = index + delta;
  if (index < 0 || index >= state.queue.length || to < 0 || to >= state.queue.length) return [state, index];
  const queue = [...state.queue];
  [queue[index], queue[to]] = [queue[to], queue[index]];
  return [{ ...state, queue }, to];
}

function remember(history, entry) {
  return [{ id: entry.id, title: entry.title }, ...history.filter((h) => h.id !== entry.id)].slice(0, HISTORY_MAX);
}

function start(state, entry) {
  return { ...state, current: entry, history: remember(state.history, entry) };
}

export function playNow(state, index) {
  const entry = state.queue[index];
  return entry ? start(remove(state, index), entry) : state;
}

// เปิดเพลงที่ระบบเลือก โดยไม่แตะเพลงที่จองไว้
export function playAuto(state, autoEntry) {
  const [e, seq] = stamp(state, autoEntry);
  return start({ ...state, seq }, e);
}

// จบเพลงหรือข้าม: เพลงที่จองมาก่อน ไม่มีก็ใช้เพลงที่ระบบเตรียมไว้
export function advance(state, autoEntry = null) {
  if (state.queue.length) return playNow(state, 0);
  if (autoEntry) return playAuto(state, autoEntry);
  return { ...state, current: null };
}

// เปลี่ยนคลิปของเพลงปัจจุบันเป็นคลิปสำรองตัวถัดไป
export function useAlternate(state) {
  const cur = state.current;
  if (!cur?.alts.length) return state;
  const [next, ...rest] = cur.alts;
  const entry = { ...cur, ...next, alts: rest };
  return { ...state, current: entry, history: remember(state.history, entry) };
}

// เพลงที่ระบบจะเปิดเอง ต้องมีคนร้อง ไม่ใช่คาราโอเกะ ไม่ซ้ำ id และไม่ซ้ำชื่อเพลงใน 50 เพลงล่าสุด
export function pickAuto(candidates, history, { knownArtists = [], avoid = [], random = null, pool = 5 } = {}) {
  const past = [...history, ...avoid].slice(0, HISTORY_MAX + avoid.length);
  const artists = artistSet(knownArtists);
  const fresh = rankSung(candidates).filter(
    (c) => !past.some((h) => h.id === c.id || sameSong(h.title, c.title, artists)),
  );
  if (!fresh.length) return null;
  return fresh[random ? Math.floor(random() * Math.min(pool, fresh.length)) : 0];
}
