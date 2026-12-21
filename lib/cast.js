// ส่งทั้งหน้าจอขึ้นทีวี: เปิดพอร์ตใน Wi-Fi เฉพาะตอนส่งอยู่ และเป็นคนกลางแลกข้อมูลต่อสายระหว่างหน้าโปรแกรมกับทีวี
// ภาพและเสียงวิ่งตรงจากเบราว์เซอร์ถึงทีวีด้วย WebRTC ไม่ผ่านเซิร์ฟเวอร์นี้
import http from 'node:http';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const BODY_MAX = 64 * 1024;
const TV_MAX = 4;
const TV_FILES = { '/': ['tv.html', 'text/html'], '/tv.js': ['tv.js', 'text/javascript'] };

// การ์ดเครือข่ายจำลอง ทีวีต่อเข้ามาไม่ได้
const VIRTUAL = /docker|^br-|veth|virbr|tailscale|zerotier|vmware|virtualbox|vbox|hyper-v|vethernet|wsl|loopback|^tun|^tap|^wg|vpn/i;

export function lanAddresses(interfaces = os.networkInterfaces()) {
  const found = [];
  for (const [name, list] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
    for (const a of list || []) {
      if (a.internal || (a.family !== 'IPv4' && a.family !== 4)) continue;
      if (!/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) continue;
      found.push({ address: a.address, wifi: /^wl|wi-?fi|wireless|wlan/i.test(name) });
    }
  }
  return found.sort((a, b) => b.wifi - a.wifi).map((a) => a.address);
}

const ipv4 = (address) => String(address || '').replace(/^::ffff:/, '');

// Chrome ซ่อน IP จริงเป็นชื่อ .local ซึ่งทีวีมักหาไม่เจอ จึงใส่ IP ที่ทั้งสองฝั่งใช้คุยกันอยู่แทน
export function revealAddress(data, address) {
  const swap = (s) => (typeof s === 'string' ? s.replace(/[\w-]+\.local\b/g, address) : s);
  const out = { ...data };
  if (out.sdp) out.sdp = swap(out.sdp);
  if (out.candidate) out.candidate = { ...out.candidate, candidate: swap(out.candidate.candidate) };
  return out;
}

export function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (d) => {
      size += d.length;
      if (size > BODY_MAX) { reject(new Error('ข้อมูลใหญ่เกิน')); req.destroy(); } else parts.push(d);
    });
    req.on('error', reject);
    req.on('end', () => {
      try {
        const data = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (!data || typeof data !== 'object') throw new Error();
        resolve(data);
      } catch { reject(new Error('ข้อมูลอ่านไม่ได้')); }
    });
  });
}

// POST จากหน้าเว็บอื่นจะมี Origin ไม่ตรงกับ Host
export const sameOrigin = (req) => !req.headers.origin || req.headers.origin === `http://${req.headers.host}`;

function openStream(res) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store' });
  const beat = setInterval(() => res.write(':\n\n'), 10000);
  res.on('close', () => clearInterval(beat));
  return (data) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(data)}\n\n`); };
}

export function createCast({ port, publicDir, host = '0.0.0.0', addresses = lanAddresses }) {
  let studio = null; // หน้าโปรแกรมที่กำลังส่ง { res, send }
  let server = null;
  const tvs = new Map(); // id -> { res, send, local, remote }

  async function handleTv(req, res) {
    const plain = (status, text = '') => { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }); res.end(text); };
    try {
      if (!/^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(req.headers.host || '')) return plain(403);
      const url = new URL(req.url, 'http://tv');
      if (req.method === 'GET' && TV_FILES[url.pathname]) {
        const [file, type] = TV_FILES[url.pathname];
        const body = await readFile(new URL(file, publicDir));
        res.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
        return res.end(body);
      }
      if (req.method === 'GET' && url.pathname === '/events') {
        if (tvs.size >= TV_MAX) return plain(503);
        const id = randomUUID();
        const send = openStream(res);
        tvs.set(id, { res, send, local: ipv4(req.socket.localAddress), remote: ipv4(req.socket.remoteAddress) });
        res.on('close', () => { if (tvs.delete(id)) studio?.send({ type: 'bye', id }); });
        send({ type: 'hello', id });
        studio?.send({ type: 'tv', id });
        return undefined;
      }
      if (req.method === 'POST' && url.pathname === '/signal' && sameOrigin(req)) {
        const { id, data } = await readJson(req);
        const tv = tvs.get(id);
        if (!tv || !data) return plain(404);
        studio?.send({ type: 'signal', id, data: revealAddress(data, tv.remote) });
        return plain(204);
      }
      return plain(404);
    } catch (e) {
      if (!res.headersSent) plain(400, e.message);
      return undefined;
    }
  }

  function stop() {
    const old = server;
    server = null;
    for (const tv of tvs.values()) tv.res.end();
    tvs.clear();
    old?.close();
    old?.closeAllConnections();
  }

  return {
    // หน้าโปรแกรมต่อเข้ามา = เริ่มส่ง ตัดสาย = เลิกส่งและปิดพอร์ต
    open(res) {
      studio?.res.end();
      stop();
      const mine = { res, send: openStream(res) };
      studio = mine;
      const srv = http.createServer(handleTv);
      server = srv;
      srv.on('error', (e) => {
        if (studio !== mine) return;
        mine.send({ type: 'error', message: e.code === 'EADDRINUSE' ? `พอร์ต ${port} มีโปรแกรมอื่นใช้อยู่` : e.message });
      });
      srv.listen(port, host, () => {
        if (studio === mine) mine.send({ type: 'ready', urls: addresses().map((a) => `${a}:${port}`) });
      });
      res.on('close', () => { if (studio === mine) { studio = null; stop(); } });
    },
    signal({ id, data }) {
      const tv = tvs.get(id);
      if (!tv || !data) return false;
      tv.send({ type: 'signal', data: revealAddress(data, tv.local) });
      return true;
    },
    stop,
  };
}
