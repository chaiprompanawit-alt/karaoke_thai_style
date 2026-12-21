// เพลงแนะนำช่วงกลางเพลง: เอารายการที่ YouTube แนะนำต่อจากเพลงนี้ มาเปลี่ยนเป็นคลิปคาราโอเกะ
import { alternates, artistSet, isKaraoke, isSung, sameSong, songQuery } from '../lib/rank.js';
import { makeEntry } from './queue.js';

export const CARDS = 3;
const FETCH_FROM = 0.2; // เริ่มหาหลังเพลงเดินไปสักพัก กดข้ามรัวๆ จะได้ไม่ยิง YouTube ฟรี
const SHOW_FROM = 0.45;
const SHOW_UNTIL = 0.75; // หาเสร็จช้ากว่านี้ไม่ขึ้นแล้ว
export const SHOW_SECONDS = 25;
const TRY_MAX = 9;

// นับด้วยเวลาของคลิป หยุดเพลงไว้การ์ดก็ค้าง เริ่มเพลงใหม่ก็ขึ้นได้อีก
export function createTiming() {
  let shownAt = null;
  return {
    reset() { shownAt = null; },
    tick({ time, duration, ready }) {
      if (!(duration > 0)) return { fetch: false, show: false };
      const at = time / duration;
      if (at < SHOW_FROM) shownAt = null;
      else if (shownAt === null && ready && at < SHOW_UNTIL) shownAt = time;
      return {
        fetch: at >= FETCH_FROM && at < SHOW_UNTIL,
        show: shownAt !== null && time >= shownAt && time < shownAt + SHOW_SECONDS,
      };
    },
  };
}

// คลิปคาราโอเกะใช้ได้เลย ส่วนต้นฉบับต้องหาคาราโอเกะของเพลงเดียวกันให้เจอ
export function toKaraoke(item, found, knownArtists = []) {
  const artists = artistSet([...knownArtists, item.channel || '']);
  const pick = isKaraoke(item) ? item : found.find((r) => isKaraoke(r) && sameSong(item.title, r.title, artists));
  return pick ? makeEntry(pick, { alts: alternates(pick, found.filter(isKaraoke), 3, knownArtists) }) : null;
}

// avoid = เพลงที่เพิ่งเล่น อยู่ในคิว หรือกำลังจะเปิด
export async function recommend(mix, avoid, search, knownArtists = []) {
  const artists = artistSet(knownArtists);
  const repeats = (item, list) => list.some((o) => o.id === item.id || sameSong(o.title, item.title, artists));
  const songs = [];
  for (const item of mix) {
    if (songs.length >= TRY_MAX) break;
    if ((isKaraoke(item) || isSung(item)) && !repeats(item, avoid) && !repeats(item, songs)) songs.push(item);
  }
  const cards = [];
  for (let i = 0; i < songs.length && cards.length < CARDS; i += CARDS) {
    const batch = songs.slice(i, i + CARDS);
    const entries = await Promise.all(batch.map(async (item) => toKaraoke(item, await search(songQuery(item.title)).catch(() => []), knownArtists)));
    for (const e of entries) if (e && cards.length < CARDS && !repeats(e, avoid) && !repeats(e, cards)) cards.push(e);
  }
  return cards;
}
