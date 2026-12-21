// ลูกเล่นวงร้องเพลง: ชื่อคนร้อง คะแนนขำๆ เสียงเชียร์ และกระดาษสี

// "ทะเลใจ @ต้น" หรือ "ทะเลใจ /ต้น" แป้นไทยไม่มี @ แต่ / อยู่ปุ่มเดียวกัน
// / ต้องมีวรรคนำหน้าและชื่อติดกัน ชื่อเพลงอย่าง AC/DC หรือ A / B จะได้ไม่โดนตัด
export function splitSinger(text) {
  const raw = text.trim();
  const m = raw.match(/^(.*?)(?:@|(?:^|\s)\/(?!\s))([^@/]*)$/);
  return m ? { q: m[1].trim(), singer: m[2].trim().slice(0, 20) } : { q: raw, singer: '' };
}

const REMARKS = [
  [97, ['ค่ายเพลงกำลังโทรมา', 'ต้นฉบับขอลาพักร้อน', 'ไมค์ขอลายเซ็น']],
  [90, ['ข้างบ้านขออีกเพลง', 'แมวที่หลับอยู่ยังตื่นมาฟัง', 'เสียงนี้ต้องมีพวงมาลัย']],
  [85, ['ข้างบ้านเริ่มเปิดหน้าต่างฟัง', 'ลูกคอมาเต็ม คีย์มาบ้าง', 'ร้องด้วยใจ คีย์ไว้ทีหลัง']],
  [80, ['ข้างบ้านปิดหน้าต่างแล้ว', 'เนื้อร้องถูกทุกคำ ทำนองแต่งใหม่', 'ไมค์ไม่ผิด ลำโพงก็ไม่ผิด']],
];
// สุ่มล้วน ไม่ได้ฟังเสียงร้อง
export function makeScore(random = Math.random) {
  const score = 80 + Math.floor(random() * 21);
  const lines = REMARKS.find(([from]) => score >= from)[1];
  return { score, remark: lines[Math.floor(random() * lines.length)] };
}

const sounds = [];
let last = -1;
export function cheer() {
  if (!sounds.length) for (const n of [1, 2, 3]) sounds.push(new Audio(`/cheer-${n}.mp3`));
  last = (last + 1 + Math.floor(Math.random() * (sounds.length - 1))) % sounds.length; // ไม่ซ้ำเสียงเดิมติดกัน
  for (const s of sounds) s.pause();
  const sound = sounds[last];
  sound.currentTime = 0;
  sound.play().catch((e) => console.warn('เสียงเชียร์ไม่ออก', e.message));
  confetti();
}

const COLORS = ['#c8102e', '#ffc857', '#f2f3f5', '#2f9e8f', '#f08a3c'];
export function confetti(count = document.documentElement.classList.contains('tv') ? 36 : 70) {
  if (document.querySelectorAll('.bit').length > 200) return; // กดรัวแล้ววิดีโอต้องไม่กระตุก
  for (let i = 0; i < count; i++) {
    const bit = document.createElement('i');
    bit.className = 'bit';
    const left = i % 2 === 0; // ยิงจากมุมล่างสองข้าง
    bit.style.cssText = `left:${left ? 0 : 100}%;background:${COLORS[i % COLORS.length]};width:${6 + Math.random() * 8}px;height:${10 + Math.random() * 10}px`;
    document.body.append(bit);
    const x = (left ? 1 : -1) * (0.05 + Math.random() * 0.5) * innerWidth;
    const up = -(0.45 + Math.random() * 0.5) * innerHeight;
    const spin = (Math.random() - 0.5) * 1400;
    const end = () => bit.remove();
    bit.animate([
      { transform: 'translate(0, 0) rotate(0)', easing: 'cubic-bezier(.1,.7,.4,1)' },
      { transform: `translate(${x * 0.8}px, ${up}px) rotate(${spin / 2}deg)`, offset: 0.35, easing: 'cubic-bezier(.5,0,.8,.6)' },
      { transform: `translate(${x}px, 40px) rotate(${spin}deg)` },
    ], { duration: 2200 + Math.random() * 1400 }).finished.then(end, end);
  }
}
