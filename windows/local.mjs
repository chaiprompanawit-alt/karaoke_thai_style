// คุยกับเซิร์ฟเวอร์คาราโอเกะในเครื่อง ใช้ร่วมกันระหว่างตัวเปิดกับตัวปิด
import http from 'node:http';

export const PORT = Number(process.env.KARAOKE_PORT) || 8787;

export function ask(path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path, method, agent: false, timeout: 2000 }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { text += d; });
      res.on('error', reject);
      res.on('end', () => { try { resolve(JSON.parse(text)); } catch (e) { reject(e); } });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

export async function ours() {
  try { return (await ask('/api/health?quick')).app === 'karaoke'; } catch { return false; }
}
