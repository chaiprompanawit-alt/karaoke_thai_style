import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createCast, readJson, sameOrigin } from './lib/cast.js';
import { search, searchSung, mix, suggest, health, cleanQuery, ID_RE } from './lib/youtube.js';

const PORT = Number(process.env.KARAOKE_PORT) || 8787;
const TV_PORT = Number(process.env.KARAOKE_TV_PORT) || PORT + 1;
const root = new URL('./', import.meta.url);
const cast = createCast({ port: TV_PORT, publicDir: new URL('public/', root) });

// เสิร์ฟเฉพาะไฟล์ในรายการนี้ จึงไม่มีทางอ่านไฟล์อื่นในเครื่อง
const FILES = {
  '/': ['public/index.html', 'text/html'],
  '/home.jpg': ['public/home.jpg', 'image/jpeg'],
  '/style.css': ['public/style.css', 'text/css'],
  '/app.js': ['public/app.js', 'text/javascript'],
  '/player.js': ['public/player.js', 'text/javascript'],
  '/cast.js': ['public/cast.js', 'text/javascript'],
  '/key.js': ['public/key.js', 'text/javascript'],
  '/key-worklet.js': ['extension/key-worklet.js', 'text/javascript'],
  '/tube.js': ['public/tube.js', 'text/javascript'],
  '/tv-remote.js': ['public/tv-remote.js', 'text/javascript'],
  '/qr.js': ['public/qr.js', 'text/javascript'],
  '/party.js': ['public/party.js', 'text/javascript'],
  '/cheer-1.mp3': ['public/cheer-1.mp3', 'audio/mpeg'],
  '/cheer-2.mp3': ['public/cheer-2.mp3', 'audio/mpeg'],
  '/cheer-3.mp3': ['public/cheer-3.mp3', 'audio/mpeg'],
  '/recommend.js': ['public/recommend.js', 'text/javascript'],
  '/queue.js': ['public/queue.js', 'text/javascript'],
  '/lib/rank.js': ['lib/rank.js', 'text/javascript'],
  '/seeds.json': ['data/seeds.json', 'application/json'],
};

function send(res, status, type, body) {
  res.writeHead(status, {
    'content-type': `${type}; charset=utf-8`,
    'cache-control': 'no-store',
    // YouTube ต้องได้ referrer ไม่งั้นจะขึ้น error 153
    'referrer-policy': 'strict-origin-when-cross-origin',
  });
  res.end(body);
}
const json = (res, status, data) => send(res, status, 'application/json', JSON.stringify(data));

// หน้าต่างโปรแกรมปิดแล้วเซิร์ฟเวอร์ดับตาม รอครู่หนึ่งเผื่อเป็นแค่โหลดหน้าใหม่หรือเปิดกลับมาทันที
const LEAVE_MS = 4000;
let leaving = null;
let windows = 0;
// หน้าโปรแกรมต่อสายค้างไว้ตลอด สายขาด = หน้าต่างปิด (รวมถึงเบราว์เซอร์ถูกปิดกะทันหัน)
function holdOpen(res) {
  windows += 1;
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
  res.write(':\n\n');
  res.on('close', () => {
    windows -= 1;
    clearTimeout(leaving);
    if (!windows) leaving = setTimeout(() => process.exit(0), LEAVE_MS);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    // กันเว็บอื่นยิงเข้ามาผ่านชื่อโดเมนที่ชี้กลับมาเครื่องนี้
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return json(res, 403, { error: 'forbidden' });
    clearTimeout(leaving);
    const url = new URL(req.url, 'http://localhost');
    const site = req.headers['sec-fetch-site'];
    if (url.pathname.startsWith('/api/') && site && site !== 'same-origin' && site !== 'none') return json(res, 403, { error: 'forbidden' });
    if (req.method === 'POST' && sameOrigin(req)) {
      if (url.pathname === '/api/cast/signal') return json(res, cast.signal(await readJson(req)) ? 200 : 404, {});
      // ปุ่มปิดโปรแกรม และตัวติดตั้งก่อนลงทับหรือถอนการติดตั้ง
      if (url.pathname === '/api/quit') {
        res.on('finish', () => process.exit(0));
        return json(res, 200, {});
      }
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'method' });

    const q = cleanQuery(url.searchParams.get('q'));
    switch (url.pathname) {
      case '/api/health':
        return json(res, 200, url.searchParams.has('quick') ? { app: 'karaoke' } : { app: 'karaoke', ytdlp: await health() });
      case '/api/alive':
        return holdOpen(res);
      case '/api/cast/events':
        return cast.open(res);
      case '/api/search':
        return json(res, 200, { q, results: await search(q) });
      case '/api/sung':
        return json(res, 200, { q, results: await searchSung(q) });
      case '/api/suggest':
        return json(res, 200, { q, suggestions: await suggest(q) });
      case '/api/mix': {
        const id = url.searchParams.get('id') || '';
        if (!ID_RE.test(id)) return json(res, 400, { error: 'bad id' });
        return json(res, 200, { id, results: await mix(id) });
      }
    }
    const file = FILES[url.pathname];
    if (!file) return send(res, 404, 'text/plain', 'ไม่พบ');
    return send(res, 200, file[1], await readFile(new URL(file[0], root)));
  } catch (e) {
    console.error(new Date().toISOString(), e.message);
    if (!res.headersSent) json(res, 502, { error: e.message });
  }
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `พอร์ต ${PORT} มีโปรแกรมอื่นใช้อยู่` : e.message);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => console.log(`คาราโอเกะพร้อมที่ http://localhost:${PORT}`));
