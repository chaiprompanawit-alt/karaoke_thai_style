// ทุกอย่างที่คุยกับ YouTube ฝั่งเซิร์ฟเวอร์อยู่ไฟล์นี้ไฟล์เดียว ถ้า yt-dlp พังให้แก้ที่นี่
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { rank, rankSung, artistSet } from './rank.js';

const artists = artistSet(JSON.parse(readFileSync(new URL('../data/seeds.json', import.meta.url))).artists);

const TIMEOUT_MS = 15000;
const CACHE_MS = 24 * 3600 * 1000;
const CACHE_MAX = 500;
export const ID_RE = /^[\w-]{11}$/;

const ytdlpBin = () => process.env.KARAOKE_YTDLP || 'yt-dlp';

export class YtdlpError extends Error {}

const WINDOWS = process.platform === 'win32';

// yt-dlp แตกโปรเซสลูก ต้องปิดทั้งชุด
function killTree(child) {
  if (WINDOWS) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill());
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
}

function run(args, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const child = spawn(ytdlpBin(), args, { stdio: ['ignore', 'pipe', 'pipe'], detached: !WINDOWS, windowsHide: true });
    const out = [];
    let err = '';
    let done = false;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      killTree(child);
      finish(reject, new YtdlpError('yt-dlp ใช้เวลานานเกิน 15 วินาที'));
    }, timeoutMs);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => { if (err.length < 4000) err += d; });
    child.on('error', (e) => finish(reject, new YtdlpError(`เรียก yt-dlp ไม่ได้: ${e.code || e.message}`)));
    // ตัดสินจาก exit code เท่านั้น เพราะ yt-dlp เตือนเรื่องเวอร์ชันทาง stderr แม้ทำงานสำเร็จ
    child.on('close', (code) => {
      if (code !== 0) return finish(reject, new YtdlpError(`yt-dlp จบด้วยรหัส ${code}: ${err.trim().split('\n').pop() || ''}`));
      finish(resolve, Buffer.concat(out).toString('utf8'));
    });
  });
}

async function playlist(target, extra = []) {
  const text = await run(['--flat-playlist', '-J', '--no-warnings', '--ignore-config', ...extra, '--', target]);
  let data;
  try { data = JSON.parse(text); } catch { throw new YtdlpError('yt-dlp ส่งข้อมูลที่อ่านไม่ได้'); }
  return (data.entries || [])
    .filter((e) => e && ID_RE.test(e.id) && e.title)
    .map((e) => ({ id: e.id, title: e.title, channel: e.channel || e.uploader || '', duration: Math.round(e.duration || 0), views: e.view_count || 0 }));
}

const cache = new Map();

async function cached(key, make) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = make();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  try {
    const result = await value;
    if (!result.length) cache.delete(key);
    return result;
  } catch (e) {
    cache.delete(key);
    throw e;
  }
}

export const cleanQuery = (q) => String(q ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);

export function karaokeQuery(q) {
  return /คาราโอเกะ|คาราโอเกะ|karaoke/i.test(q) ? q : `คาราโอเกะ ${q}`;
}

export async function search(raw) {
  const q = cleanQuery(raw);
  if (!q) return [];
  return cached(`s:${q}`, async () => rank(await playlist(`ytsearch15:${karaokeQuery(q)}`), q, artists));
}

// ต้นฉบับที่มีคนร้อง สำหรับเพลงที่ระบบเปิดเอง
export async function searchSung(raw) {
  const q = cleanQuery(raw);
  if (!q) return [];
  return cached(`o:${q}`, async () => rankSung(await playlist(`ytsearch15:${q} official mv`)));
}

export async function mix(id) {
  if (!ID_RE.test(id)) return [];
  return cached(`m:${id}`, async () => {
    const items = await playlist(`https://www.youtube.com/watch?v=${id}&list=RD${id}`, ['--playlist-end', '30']);
    return rank(items.filter((it) => it.id !== id));
  });
}

export async function suggest(raw) {
  const q = cleanQuery(raw);
  if (!q) return [];
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=th&ie=utf-8&oe=utf-8&q=${encodeURIComponent(q)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    const data = await res.json();
    return (data[1] || []).filter((s) => typeof s === 'string').slice(0, 6);
  } catch {
    return []; // คำแนะนำไม่มีก็ยังค้นและจองได้
  }
}

export async function health() {
  try {
    return (await run(['--version'], WINDOWS ? TIMEOUT_MS : 5000)).trim();
  } catch {
    return null;
  }
}
