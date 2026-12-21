import { launch, check, done, assert, sleep } from './lib.js';
import { item, problemTools } from './problem-tools.js';

const app = await launch({ port: 8813, headful: true });
const { load, log } = problemTools(app);

await check('ล้มเหลวติดกัน 3 เพลง: หยุดวน คิวไม่หาย ลองใหม่ทุก 30 วินาที', async () => {
  await load(['bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd', 'eeeeeeeeeee'].map((id, i) => item(id, `เสีย${i + 1}`)));
  await app.wait('หยุดวน', "window.karaoke.halted === 'offline'", 30000);
  assert.ok((await app.text('msg')).includes('ต่อ YouTube ไม่ได้'));
  assert.equal((await app.state()).queue.length, 4, 'เพลงที่จองต้องอยู่ครบ');
  const tries = (await log()).length;
  await sleep(10000);
  assert.equal((await log()).length, tries, 'ระหว่างรอต้องไม่วน');
  await app.wait('ลองใหม่', `window.__log.length > ${tries}`, 30000);
  await app.wait('กลับไปรอ', "window.karaoke.halted === 'offline'", 15000);
  await sleep(3000);
  assert.equal((await log()).length, tries + 1, 'ลองใหม่ครั้งเดียวแล้วรอต่อ');
  assert.equal((await app.state()).queue.length, 4);
});

await app.close();
done();
