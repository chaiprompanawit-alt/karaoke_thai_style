// ตัวช่วยของเทสต์กรณีมีปัญหา
import { sleep } from './lib.js';

export const GOOD = ['dqC_UuURbLs', '1PYJ7XvFKcQ']; // คลิปที่เล่นฝังได้จาก reference/
export const item = (id, title, alts = []) => ({ id, title, channel: 'ทดสอบ', duration: 240, auto: false, alts: alts.map((a) => ({ id: a, title: `${title} สำรอง`, channel: 'ทดสอบ', duration: 240 })) });

export const problemTools = (app) => ({
  // ใส่คิวที่ต้องการแล้วโหลดหน้าใหม่ เหมือนเปิดโปรแกรมที่มีคิวค้าง
  async load(queue) {
    const state = { queue: queue.map((e, i) => ({ ...e, uid: i + 1 })), current: null, history: [], seq: queue.length };
    await app.eval(`localStorage.setItem('karaoke.v1', ${JSON.stringify(JSON.stringify(state))}); window.__old = 1; location.reload()`);
    await sleep(500);
    await app.wait('โหลดใหม่', '!window.__old && !!window.karaoke');
    await app.eval(`window.__log = []; window.__msg = []; { const w = console.warn; console.warn = (...a) => { __log.push(a.join(' ')); w(...a); }; }
      new MutationObserver(() => __msg.push(document.getElementById('msg').textContent)).observe(document.getElementById('msg'), { childList: true })`);
    await app.leaveHome();
  },
  seen: () => app.eval('window.__msg.join(" / ")'),
  log: () => app.eval('window.__log'),
});
