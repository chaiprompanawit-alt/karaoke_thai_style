// ปรับคีย์ ปกติส่วนเสริมใน extension/ แปลงเสียงแล้วเล่นออกคอมพิวเตอร์
// ตอนแชร์ขึ้นทีวี แปลงในหน้านี้แล้วส่งไปกับภาพแทน (ดู cast.js)
export const KEY_MAX = 6;
export const keyText = (n) => (n ? `คีย์ ${n > 0 ? '+' : '−'}${Math.abs(n)}` : 'คีย์ปกติ');

let count = 0;
export function askExtension(semis, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const id = ++count;
    const finish = (error) => {
      clearTimeout(timer);
      removeEventListener('message', onReply);
      if (error) reject(new Error(error)); else resolve();
    };
    const onReply = (e) => {
      if (e.source === window && e.data?.karaoke === 'key-reply' && e.data.id === id) finish(e.data.error);
    };
    const timer = setTimeout(finish, timeoutMs, 'ส่วนเสริมปรับคีย์ไม่ตอบ');
    addEventListener('message', onReply);
    postMessage({ karaoke: 'key', id, semis }, location.origin);
  });
}

// output(): ฟังก์ชันตั้งคีย์ของทีวี หรือ null ถ้าไม่ได้แชร์อยู่
export function createKey({ tv, onChange, onError, extension = askExtension }) {
  let semis = 0;
  let local = 0; // คีย์ที่ส่วนเสริมใช้อยู่
  let work = Promise.resolve();

  // ทำทีละขั้น ใช้ค่าล่าสุดเสมอ และไม่ให้เสียงออกสองทางพร้อมกัน
  function apply() {
    work = work.then(async () => {
      const setTv = tv();
      const wanted = setTv ? 0 : semis;
      if (wanted !== local) { await extension(wanted); local = wanted; }
      if (setTv) await setTv(semis);
    }).catch((e) => {
      console.warn('ปรับคีย์ไม่ได้', e);
      local = 0;
      if (!semis) return;
      semis = 0;
      onChange(0);
      onError();
    });
    return work;
  }
  function set(n) {
    const next = Math.max(-KEY_MAX, Math.min(KEY_MAX, n));
    if (next === semis) return work;
    semis = next;
    onChange(semis);
    return apply();
  }
  return { get semis() { return semis; }, step: (d) => set(semis + d), reset: () => set(0), reroute: apply };
}
