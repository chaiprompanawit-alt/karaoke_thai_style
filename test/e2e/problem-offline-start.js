import { launch, check, done, sleep } from './lib.js';

await check('เปิดตอนต่อ youtube.com ไม่ได้: มีข้อความ ไม่จอเงียบ', async () => {
  const app = await launch({ port: 8815, headful: true });
  try {
    await app.send('Network.enable');
    await app.send('Network.setBlockedURLs', { urls: ['*youtube.com/iframe_api*'] });
    await app.send('Page.enable');
    await app.send('Page.reload', { ignoreCache: true });
    await sleep(500);
    await app.leaveHome(); // กดตั้งแต่เครื่องเล่นยังไม่มา ต้องจำไว้แล้วเริ่มให้เอง
    await app.wait('ข้อความ', "document.getElementById('msg').textContent.includes('ต่อ YouTube ไม่ได้') && !window.karaoke.player", 25000);
    await app.send('Network.setBlockedURLs', { urls: [] });
    await app.playing(60000);
    return 'เลิกบล็อกแล้วลองใหม่เองจนเล่นได้';
  } finally { await app.close(); }
});

done();
