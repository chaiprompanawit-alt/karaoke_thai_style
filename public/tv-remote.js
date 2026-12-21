// ฝั่งทีวีของรีโมทมือถือ: รับคำสั่งจากมือถือ ส่งสภาพล่าสุดกลับ และวาดคิวอาร์
import qrcode from './qr.js';

const STATE_MS = 400;
const ADDRESS_MS = 5000;

// ที่เก็บคิวและค่าต่างๆ หน้าตาเหมือน localStorage แต่แอปเขียนลงไฟล์ให้ทันที
// localStorage ของ WebView รอเป็นนาทีกว่าจะลงดิสก์ ปิดทีวีแล้วคิวหาย
export async function openStore() {
  let values = {};
  try { values = await (await fetch('/api/tv/saved')).json(); } catch { /* ยังไม่เคยเก็บ หรือไฟล์เสีย เริ่มใหม่ */ }
  let writing = false;
  let dirty = false;
  async function write() {
    dirty = true;
    if (writing) return;
    writing = true;
    while (dirty) {
      dirty = false;
      try { await fetch('/api/tv/saved', { method: 'POST', body: JSON.stringify(values) }); } catch { /* ครั้งหน้าเก็บใหม่ */ }
    }
    writing = false;
  }
  return {
    getItem: (key) => values[key] ?? null,
    setItem(key, value) {
      if (values[key] === String(value)) return;
      values[key] = String(value);
      write();
    },
  };
}

// คิวอาร์เป็น SVG เส้นเดียว คมทุกขนาด
export function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const edge = 4; // ขอบขาวตามมาตรฐาน กล้องจะได้จับกรอบได้
  return `<svg viewBox="${-edge} ${-edge} ${n + edge * 2} ${n + edge * 2}" shape-rendering="crispEdges" role="img" aria-label="คิวอาร์สำหรับมือถือ"><path fill="#fff" d="M${-edge} ${-edge}h${n + edge * 2}v${n + edge * 2}h-${n + edge * 2}z"/><path d="${d}"/></svg>`;
}

// snapshot() = สภาพล่าสุด, handle(cmd) = ทำตามคำสั่งแล้วคืนคำตอบ, onAddress({ urls, pin })
export function startRemote({ snapshot, handle, onAddress }) {
  let sent = '';
  let sending = false;
  async function push() {
    const now = JSON.stringify(snapshot());
    if (sending || now === sent) return;
    sending = true;
    try { if ((await fetch('/api/tv/state', { method: 'POST', body: now })).ok) sent = now; } catch { /* รอบหน้าส่งใหม่ */ }
    sending = false;
  }
  setInterval(push, STATE_MS);

  const events = new EventSource('/api/tv/events');
  events.onmessage = async (m) => {
    const { id, body } = JSON.parse(m.data);
    let reply;
    try { reply = await handle(JSON.parse(body)); } catch (e) { console.warn('คำสั่งจากมือถือไม่สำเร็จ', e); reply = { error: 'failed' }; }
    push();
    fetch(`/api/tv/reply?id=${id}`, { method: 'POST', body: JSON.stringify(reply || {}) }).catch(() => {});
  };

  // เราเตอร์อาจแจกที่อยู่ใหม่ หรือเพิ่งต่อ Wi-Fi ติด คิวอาร์ต้องตามให้ทัน
  let last = '';
  async function address() {
    try {
      const { pin, urls } = await (await fetch('/api/tv/info')).json();
      const now = `${urls[0] || ''}#${pin}`;
      if (now !== last) { last = now; onAddress({ url: urls[0] || '', pin }); }
    } catch { /* ลองใหม่รอบหน้า */ }
  }
  address();
  setInterval(address, ADDRESS_MS);
}

// ปรับคีย์บนทีวี: แอปใส่สคริปต์ไว้ในกรอบเครื่องเล่น (KeyFrame ในแอป) คุยกันด้วยข้อความ
export function createFrameKey(frame) {
  const YOUTUBE = 'https://www.youtube.com';
  let ready = false;
  let count = 0;
  const replies = new Map();
  addEventListener('message', (e) => {
    if (e.origin !== YOUTUBE || e.source !== frame()?.contentWindow) return;
    if (e.data?.karaoke === 'key-ready') ready = true;
    if (e.data?.karaoke === 'key-reply') replies.get(e.data.id)?.(e.data.error);
  });
  return {
    get ready() { return ready; },
    set: (semis) => new Promise((resolve, reject) => {
      const id = ++count;
      const finish = (error) => { clearTimeout(timer); replies.delete(id); if (error) reject(new Error(error)); else resolve(); };
      const timer = setTimeout(finish, 5000, 'เครื่องเล่นไม่ตอบ');
      replies.set(id, finish);
      frame()?.contentWindow.postMessage({ karaoke: 'key', id, semis }, YOUTUBE);
    }),
  };
}
