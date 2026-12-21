// ค้นเพลงโดยไม่ใช้ yt-dlp ใช้บนทีวี ถามช่องทางเดียวกับที่หน้าเว็บ YouTube ใช้
// ส่งข้อมูลหน้าตาเดียวกับ server.js ส่วนอื่นของโปรแกรมจึงไม่ต้องรู้ว่าอยู่บนทีวีหรือคอมพิวเตอร์
import { cleanQuery, karaokeQuery, rank, rankSung, artistSet } from '../lib/rank.js';

const CACHE_MS = 24 * 3600 * 1000;
const CACHE_MAX = 200;
const VIDEOS_ONLY = 'EgIQAfABAQ==';

const text = (t) => t?.simpleText ?? t?.runs?.map((r) => r.text).join('') ?? '';
const number = (s) => Number(String(s).replace(/\D/g, '')) || 0;

// "4:24" → 264, "1:02:03" → 3723, ถ่ายทอดสดไม่มีความยาว → 0
export function seconds(s) {
  return /^\d+(:\d+)+$/.test(s) ? s.split(':').reduce((total, part) => total * 60 + Number(part), 0) : 0;
}

// YouTube ย้ายที่ของข้อมูลบ่อย จึงไล่หาจากชื่อกล่อง ไม่ผูกกับเส้นทาง
function findAll(node, key, found = []) {
  if (!node || typeof node !== 'object') return found;
  for (const [k, v] of Object.entries(node)) if (k === key) found.push(v); else findAll(v, key, found);
  return found;
}

export function parseVideos(data, key) {
  return findAll(data, key).filter((v) => /^[\w-]{11}$/.test(v?.videoId) && text(v.title)).map((v) => ({
    id: v.videoId,
    title: text(v.title),
    channel: text(v.ownerText) || text(v.longBylineText) || text(v.shortBylineText),
    duration: seconds(text(v.lengthText)),
    views: number(text(v.viewCountText)),
  }));
}
export const parseSearch = (data) => parseVideos(data, 'videoRenderer').slice(0, 15);
export const parseMix = (data) => parseVideos(data, 'playlistPanelVideoRenderer').slice(0, 30);

// เลขรุ่นของหน้าเว็บ YouTube เป็นวันที่ ใช้ของเดือนก่อน เลขเก่าเกินไปวันหนึ่งอาจไม่รับ
export function clientVersion(now = Date.now()) {
  const day = new Date(Math.max(now - 30 * 24 * 3600 * 1000, Date.UTC(2026, 10, 20)));
  return `2.${day.toISOString().slice(0, 10).replace(/-/g, '')}.00.00`;
}

async function ask(kind, body) {
  const res = await fetch(`/api/yt/${kind}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: clientVersion(), hl: 'en' } }, ...body }),
  });
  if (!res.ok) throw new Error(`YouTube ตอบ ${res.status}`);
  return res.json();
}

const cache = new Map();
async function cached(key, make) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = make();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  try {
    const list = await value;
    if (!list.length) cache.delete(key);
    return list;
  } catch (e) { cache.delete(key); throw e; }
}

const find = async (query) => parseSearch(await ask('search', { query, params: VIDEOS_ONLY }));

// รับที่อยู่แบบเดียวกับ API ของ server.js
export function createTube(knownArtists) {
  return async function tube(path) {
    const url = new URL(path, 'http://tv');
    const q = cleanQuery(url.searchParams.get('q'));
    const id = url.searchParams.get('id');
    switch (url.pathname) {
      case '/api/search':
        return { q, results: q ? await cached(`s:${q}`, async () => rank(await find(karaokeQuery(q)), q, artistSet(knownArtists()))) : [] };
      case '/api/sung':
        return { q, results: q ? await cached(`o:${q}`, async () => rankSung(await find(`${q} official mv`))) : [] };
      case '/api/mix':
        return { id, results: await cached(`m:${id}`, async () => rank(parseMix(await ask('next', { videoId: id, playlistId: `RD${id}` })).filter((it) => it.id !== id))) };
      case '/api/suggest': {
        const res = await fetch(`/api/yt/suggest?q=${encodeURIComponent(q)}`);
        const data = res.ok ? await res.json() : [];
        return { q, suggestions: (data[1] || []).filter((s) => typeof s === 'string').slice(0, 6) };
      }
      default: throw new Error(`ไม่รู้จัก ${path}`);
    }
  };
}
