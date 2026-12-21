// แถว "ค้างไม่เล่นเกิน 45 วินาที": จำลองโดยให้เครื่องเล่นรายงานว่ากำลังโหลดค้าง
import { launch, check, done, assert, sleep, needsWindow } from './lib.js';

needsWindow();

const freeze = 'const p = window.karaoke.player.raw; const t = p.getCurrentTime(); p.getPlayerState = () => 3; p.getCurrentTime = () => t;';

await Promise.all([
  check('ค้างเกิน 45 วินาที: เปลี่ยนคลิป', async () => {
    const app = await launch({ port: 8806, headful: true });
    try {
      await app.playing();
      const before = (await app.state()).current;
      await app.eval(`window.__log = []; const w = console.warn; console.warn = (...a) => { __log.push(a.join(' ')); w(...a); }; { ${freeze} }`);
      await sleep(40000);
      assert.equal((await app.eval('window.__log.length')), 0, 'ยังไม่ครบ 45 วินาที');
      await app.wait('ตัดสินใจ', 'window.__log.length > 0', 15000);
      const log = await app.eval('window.__log[0]');
      assert.ok(log.includes('stall'), log);
      await app.wait('เปลี่ยนคลิป', `window.karaoke.state.current?.id !== ${JSON.stringify(before.id)}`);
      return log;
    } finally { await app.close(); }
  }),
  check('กดหยุดเอง 50 วินาที: ไม่นับว่าค้าง', async () => {
    const app = await launch({ port: 8807, headful: true });
    try {
      await app.playing();
      const before = (await app.state()).current.id;
      await app.key('F6');
      await app.wait('หยุด', 'window.karaoke.player.raw.getPlayerState() === 2');
      await sleep(50000);
      assert.equal((await app.state()).current.id, before);
      assert.equal(await app.eval('window.karaoke.player.raw.getPlayerState()'), 2);
    } finally { await app.close(); }
  }),
]);
done();
