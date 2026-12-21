// ปรับคีย์กับเพลงจริง กดปุ่มระดับระบบเพราะปุ่มลัดของส่วนเสริมไม่ผ่านหน้าเว็บ ต้องใช้หน้าต่างจริงบน X11
import { execFileSync } from 'node:child_process';
import { launch, check, done, assert, sleep, needsWindow, root } from './lib.js';

needsWindow();
const file = (name) => decodeURIComponent(new URL(`test/e2e/${name}`, root).pathname);
const press = (keys) => execFileSync('python3', [file('press.py'), keys]);
const app = await launch({ port: 8823, headful: true, mute: !process.env.KARAOKE_TEST_SOUND, env: { KARAOKE_CHROME: file('chrome-with-extension.js') } });
await app.playing();
await sleep(2000);
const chip = () => app.text('key');

await check('Ctrl+↑ ↑ ↓: คีย์ขึ้นลงทีละครึ่งเสียง เพลงไม่เริ่มใหม่ จอไม่ขยับ พิมพ์ต่อได้', async () => {
  const uid = (await app.state()).current.uid;
  const size = await app.eval('innerWidth + "x" + innerHeight');
  const from = await app.eval('window.karaoke.player.raw.getCurrentTime()');
  press('Control_L+Up');
  await app.wait('คีย์ +1', "document.getElementById('key').textContent === 'คีย์ +1'", 5000);
  press('Control_L+Up');
  await app.wait('คีย์ +2', "document.getElementById('key').textContent === 'คีย์ +2'", 5000);
  press('Control_L+Down');
  await app.wait('คีย์ +1', "document.getElementById('key').textContent === 'คีย์ +1'", 5000);
  await sleep(1500);
  assert.equal(await chip(), 'คีย์ +1', await app.text('msg'));
  assert.equal(await app.eval("import('/key.js').then((k) => k.askExtension(1)).then(() => 'ok', (e) => e.message)"), 'ok');
  assert.equal((await app.state()).current.uid, uid);
  assert.ok((await app.eval('window.karaoke.player.raw.getCurrentTime()')) > from + 1);
  assert.equal(await app.eval('innerWidth + "x" + innerHeight'), size);
  press('a');
  await sleep(200);
  assert.equal(await app.eval("document.getElementById('q').value"), 'a');
  await app.key('Escape');
});
await check('ข้ามเพลงแล้วกลับเป็นคีย์ปกติ และปรับเพลงใหม่ได้', async () => {
  await app.key('F5');
  await app.playing();
  assert.equal(await chip(), 'คีย์ปกติ');
  press('Control_L+Down');
  await app.wait('คีย์ −1', "document.getElementById('key').textContent === 'คีย์ −1'", 5000);
  await sleep(1000);
  assert.equal(await chip(), 'คีย์ −1', await app.text('msg'));
});
await app.close();
done();
