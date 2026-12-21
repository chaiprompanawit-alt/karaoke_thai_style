// ปิดเซิร์ฟเวอร์คาราโอเกะก่อนลงทับหรือถอนการติดตั้ง ไม่แตะโปรแกรมอื่นที่ใช้พอร์ตเดียวกัน
import { ask, ours } from './local.mjs';

if (await ours()) {
  await ask('/api/quit', 'POST').catch(() => {});
  for (let i = 0; i < 25 && (await ours()); i++) await new Promise((r) => setTimeout(r, 200));
  await new Promise((r) => setTimeout(r, 500)); // รอ Windows ปล่อยไฟล์
}
