// คนกลางระหว่างหน้าโปรแกรมกับส่วนเสริม ใส่เข้ามาทุกครั้งที่กดปุ่มลัด จึงต้องกันไม่ให้ทำงานซ้อน
if (!globalThis.karaokeKey) {
  globalThis.karaokeKey = true;
  addEventListener('message', async (e) => {
    if (e.source !== window || e.origin !== location.origin || e.data?.karaoke !== 'key') return;
    let reply;
    try { reply = await chrome.runtime.sendMessage({ type: 'key', semis: e.data.semis }); } catch (x) { reply = { error: String(x) }; }
    postMessage({ karaoke: 'key-reply', id: e.data.id, ...reply }, location.origin);
  });
  chrome.runtime.onMessage.addListener((m) => { if (m.step) postMessage({ karaoke: 'key-step', step: m.step }, location.origin); });
}
