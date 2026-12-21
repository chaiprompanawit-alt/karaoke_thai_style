import { launch, check, done, assert, needsWindow } from './lib.js';
import { GOOD, item, problemTools } from './problem-tools.js';

needsWindow();

await Promise.all([['yt-dlp พัง', '/bin/false', 8814], ['ไม่มี yt-dlp', '/nonexistent/yt-dlp', 8816]].map(([label, bin, port]) =>
  check(`${label}: เพลงกับคิวยังทำงาน และบอกให้อัปเดต`, async () => {
    const app = await launch({ port, headful: true, env: { KARAOKE_YTDLP: bin } });
    const { load } = problemTools(app);
    try {
      await load([item(GOOD[0], 'เพลงแรก'), item(GOOD[1], 'เพลงสอง')]);
      await app.playing();
      await app.wait('คำเตือน', "document.getElementById('msg').textContent.includes('yt-dlp')");
      await app.type('ทะเลใจ');
      await app.wait('ข้อความในผลค้น', "document.getElementById('results').textContent.includes('อัปเดต yt-dlp')");
      await app.key('Escape');
      if (label === 'yt-dlp พัง') {
        await app.finishSong();
        assert.equal((await app.playing()).id, GOOD[1]);
        // คิวหมดและหาเพลงอัตโนมัติไม่ได้: ต้องบอก ไม่ใช่จอเงียบ
        await app.finishSong().catch(() => {});
        await app.wait('บอกว่าหาเพลงไม่ได้', "document.getElementById('msg').textContent.includes('yt-dlp')", 15000);
      }
    } finally { await app.close(); }
  })));
done();
