// คลิป GMM Karaoke ต้องข้ามการ์ตูนของค่ายไปเริ่มที่ป้ายชื่อเพลง คลิปช่องอื่นเริ่มตั้งแต่ต้น
import { launch, check, done, assert, sleep } from './lib.js';

const app = await launch({ port: 8823, headful: true });
await app.playing();
const time = () => app.eval('window.karaoke.player.raw.getCurrentTime()');

await check('จองเพลงจาก GMM Karaoke แล้วเริ่มที่วินาที 14', async () => {
  await app.book('ใจสั่งมา LOSO');
  await app.wait('คิวมี 1', 'window.karaoke.state.queue.length === 1');
  assert.equal((await app.state()).queue[0].channel, 'GMM Karaoke');
  await app.key('F5');
  await app.playing();
  const t = await time();
  assert.ok(t >= 13.5 && t < 18, `${t}`);
  return `เริ่มที่ ${t.toFixed(1)} วินาที`;
});

await check('กด Home เริ่มใหม่ ก็ข้ามอินโทรด้วย', async () => {
  await app.eval('window.karaoke.player.raw.seekTo(60, true)');
  await sleep(1000);
  await app.key('Home');
  await sleep(1000);
  const t = await time();
  assert.ok(t >= 13.5 && t < 18, `${t}`);
});

await check('ช่องอื่นเริ่มตั้งแต่ต้น', async () => {
  await app.key('F5');
  const song = await app.playing();
  assert.notEqual((await app.state()).current.channel, 'GMM Karaoke');
  const t = await time();
  assert.ok(t < 5, `${song.title} ${t}`);
});
await app.close();
done();
