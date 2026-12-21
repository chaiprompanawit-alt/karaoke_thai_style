// ส่งทั้งหน้าจอขึ้นทีวี: ใช้ Chrome อีกตัวแทนเบราว์เซอร์ทีวี ต่อผ่าน IP ของ Wi-Fi จริง
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, connect, check, done, assert, waitFor, sleep, needsWindow } from './lib.js';

needsWindow();

const PORT = 8821;
// --mute-audio ทำให้เสียงที่จับได้เงียบไปด้วย จึงใช้ --disable-audio-output ซึ่งไม่ออกลำโพงแต่ยังจับเสียงได้
const app = await launch({ port: PORT, headful: true, mute: false, flags: '--disable-audio-output' });
const shots = process.env.KARAOKE_SHOTS;
let tv;

async function openTv(url) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'karaoke-tv-'));
  const child = spawn('google-chrome', [`--user-data-dir=${profile}`, '--headless=new', '--window-size=1920,1080', '--mute-audio', '--no-first-run',
    '--remote-debugging-port=9871', ...(process.env.KARAOKE_TV_STRICT ? [] : ['--autoplay-policy=no-user-gesture-required']), url], { stdio: 'ignore' });
  const target = await waitFor('หน้าทีวี', async () => (await (await fetch('http://127.0.0.1:9871/json')).json()).find((t) => t.type === 'page' && t.url.startsWith(url)));
  const send = await connect(target.webSocketDebuggerUrl);
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
  return {
    send, eval: evaluate,
    async shot(name) {
      if (!shots) return;
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(shots, name), Buffer.from(data, 'base64'));
    },
    async close() {
      const exited = new Promise((r) => child.on('exit', r));
      child.kill();
      await exited;
      await sleep(300);
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
}
const inbound = (kind) => app.eval(`(async () => { const [p] = window.karaoke.caster.peers.values(); if (!p) return null;
  const s = [...(await p.pc.getStats()).values()]; const o = s.find((x) => x.type === 'outbound-rtp' && x.kind === '${kind}'); const m = s.find((x) => x.type === 'media-source' && x.kind === '${kind}'); const c = s.find((x) => x.id === o?.codecId);
  return { codec: c?.mimeType, fmtp: c?.sdpFmtpLine, w: o?.frameWidth, h: o?.frameHeight, fps: o?.framesPerSecond, encoder: o?.encoderImplementation, limit: o?.qualityLimitationReason, energy: m?.totalAudioEnergy, bytes: o?.bytesSent }; })()`);

try {
  await app.playing();
  await app.eval('window.karaoke.player.raw.seekTo(40, true)'); // ข้ามช่วงต้นเพลงที่อาจเงียบ
  let url;
  await check('ก่อนกด F8 ไม่มีพอร์ตเปิดออก Wi-Fi', async () => {
    await assert.rejects(fetch(`http://127.0.0.1:${PORT + 1}/`));
  });
  await check('กด F8 แล้วขึ้นที่อยู่ให้พิมพ์บนทีวี', async () => {
    await app.key('F8');
    await app.wait('ที่อยู่', "/^\\d+\\.\\d+\\.\\d+\\.\\d+:\\d+/.test(document.getElementById('tv-url').textContent)", 10000);
    url = `http://${(await app.text('tv-url')).split(' ')[0]}/`;
    if (shots) await app.shot(path.join(shots, 'pc-waiting.png'));
    return url;
  });
  await check('ทีวีได้ภาพทั้งหน้าจอพร้อมเสียง', async () => {
    tv = await openTv(url);
    await waitFor('ภาพบนทีวี', () => tv.eval("(() => { const v = document.getElementById('screen'); return v.videoWidth > 0 && !v.paused && document.getElementById('note').className === 'off'; })()"), 15000);
    await app.wait('สถานะ', "document.getElementById('tv-title').textContent === 'กำลังแสดงบนทีวี'", 5000);
    await sleep(5000);
    const [v, a] = [await inbound('video'), await inbound('audio')];
    assert.ok(v.fps >= 15, JSON.stringify(v));
    assert.ok(a.energy > 0, `เสียงเงียบ ${JSON.stringify(a)}`);
    assert.ok(a.fmtp.includes('stereo=1'), a.fmtp);
    const size = await app.eval('innerWidth / innerHeight');
    assert.ok(Math.abs(v.w / v.h - size) < 0.02, 'ภาพไม่เต็มหน้าโปรแกรม');
    return `${v.codec} ${v.w}x${v.h} ${v.fps} fps (${v.encoder}, ${v.limit}) เสียง ${a.codec} energy ${a.energy.toFixed(3)}`;
  });
  await check('ระหว่างส่ง สั่งเบราว์เซอร์ไม่ให้ออกเสียงที่คอมพิวเตอร์ซ้อน', async () => {
    assert.equal(await app.eval('window.karaoke.caster.stream.getAudioTracks()[0].getSettings().suppressLocalAudioPlayback'), true);
  });
  await check('พิมพ์เพลงที่คอมพิวเตอร์ แถบผลค้นหาขึ้นบนทีวี', async () => {
    await app.type('ทะเลใจ');
    await app.wait('ผลค้น', "!!document.querySelector('#results li.sel')", 15000);
    await sleep(1500);
    await tv.shot('tv-typing.png');
    // ดูเฉพาะตำแหน่งของแถวที่เลือก วิดีโอที่มีสีแดงอยู่แล้วจะได้ไม่ทำให้ผลเพี้ยน
    const row = await app.eval("(() => { const r = document.querySelector('#results li.sel').getBoundingClientRect(); return { x: r.x / innerWidth, y: r.y / innerHeight, w: r.width / innerWidth, h: r.height / innerHeight }; })()");
    const red = await tv.eval(`(() => { const r = ${JSON.stringify(row)}; const v = document.getElementById('screen'); const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; const x = c.getContext('2d'); x.drawImage(v, 0, 0);
      const d = x.getImageData(Math.round(r.x * c.width), Math.round(r.y * c.height), Math.round(r.w * c.width), Math.round(r.h * c.height)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 170 && d[i + 1] < 50 && d[i + 2] < 90) n++; return n / (d.length / 4); })()`);
    assert.ok(red > 0.6, `แถวที่เลือกเป็นสีแดง ${red}`);
    await app.key('Escape');
  });
  await check('รีเฟรชหน้าทีวีแล้วภาพกลับมาเอง', async () => {
    await tv.send('Page.reload');
    await sleep(1500);
    await waitFor('ภาพกลับมา', () => tv.eval("(() => { const v = document.getElementById('screen'); return v.videoWidth > 0 && v.currentTime > 0.5; })()"), 15000);
    assert.equal(await app.eval('window.karaoke.caster.peers.size'), 1);
  });
  await check('เปลี่ยนเพลงระหว่างส่ง ภาพไม่หลุด', async () => {
    const t = await tv.eval("document.getElementById('screen').currentTime");
    await app.key('F5');
    await app.playing();
    await sleep(1500);
    assert.ok((await tv.eval("document.getElementById('screen').currentTime")) > t + 1);
  });
  await check('กด F8 อีกครั้ง เลิกส่ง ปิดพอร์ต ทีวีบอกวิธีส่งใหม่ แล้วส่งใหม่ต่อได้เอง', async () => {
    await app.key('F8');
    await waitFor('ทีวีรู้ว่าเลิก', () => tv.eval("document.getElementById('title').textContent.includes('เลิกส่ง') && document.getElementById('note').className === ''"), 8000);
    await assert.rejects(fetch(url));
    assert.equal(await app.eval("document.getElementById('tv-info').hidden && document.getElementById('tv-toggle').getAttribute('aria-checked') === 'false'"), true);
    await tv.shot('tv-stopped.png');
    await app.key('F8');
    await waitFor('ต่อกลับเอง', () => tv.eval("document.getElementById('note').className === 'off'"), 20000);
  });
  await check('ปรับคีย์ระหว่างแชร์: ทีวีได้เสียงที่แปลงแล้ว กลับคีย์ปกติก็ยังมีเสียง', async () => {
    const track = () => app.eval("(() => { const [p] = window.karaoke.caster.peers.values(); const t = p.pc.getSenders().find((s) => s.track?.kind === 'audio').track; return t === window.karaoke.caster.stream.getAudioTracks()[0] ? 'เดิม' : 'แปลงแล้ว'; })()");
    const heard = async () => { const a = (await inbound('audio')).energy; await sleep(1500); return (await inbound('audio')).energy - a; };
    assert.equal(await track(), 'เดิม');
    await app.eval('window.karaoke.key.step(1)');
    await waitFor('เสียงแปลงแล้ว', async () => (await track()) === 'แปลงแล้ว', 5000);
    const shifted = await heard();
    assert.ok(shifted > 0, 'เสียงเงียบหลังปรับคีย์');
    await app.eval('window.karaoke.key.step(-1)');
    await waitFor('เสียงเดิม', async () => (await track()) === 'เดิม', 5000);
    assert.ok((await heard()) > 0, 'เสียงเงียบหลังกลับคีย์ปกติ');
  });
  await check('คลิกสวิตช์บนหน้าจอ ปิดแล้วเปิดแชร์ได้ และพิมพ์เพลงต่อได้ทันที', async () => {
    const click = async () => {
      await app.key('ArrowDown'); // สวิตช์อยู่ในหน้าต่างคิว
      const [x, y] = await app.eval("(() => { const r = document.querySelector('#tv-toggle i').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()");
      await app.click(x, y);
    };
    await click();
    await app.wait('ปิด', "document.getElementById('tv-state').textContent === 'ปิด' && !window.karaoke.caster.active", 3000);
    if (shots) await app.shot(path.join(shots, 'pc-off.png'));
    await sleep(500);
    await click();
    await app.wait('เปิด', "document.getElementById('tv-state').textContent === 'เปิด'", 5000);
    await waitFor('ทีวีต่อกลับ', () => tv.eval("document.getElementById('note').className === 'off'"), 20000);
    assert.equal(await app.eval('document.activeElement.id'), 'q');
  });
  await check('พอร์ตทีวีไม่เปิดเผยอย่างอื่น', async () => {
    for (const p of ['api/search?q=a', 'api/quit', 'app.js', 'server.js', '../server.js']) assert.equal((await fetch(url + p)).status, 404, p);
    assert.equal((await fetch(`${url}signal`, { method: 'POST', headers: { origin: 'http://evil.example' }, body: '{}' })).status, 404);
  });
} finally {
  await tv?.close();
  await app.close();
}
done();
