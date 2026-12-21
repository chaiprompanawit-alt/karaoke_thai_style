// เปิดหน้าที่ซ่อนอยู่ให้เล่นเสียง และขอสิทธิ์จับเสียงของแท็บโปรแกรม
const toSpeaker = (message) => chrome.runtime.sendMessage({ ...message, to: 'speaker' });

async function setKey(tabId, semis) {
  if (!(await chrome.offscreen.hasDocument())) {
    if (!semis) return { ok: true };
    await chrome.offscreen.createDocument({ url: 'speaker.html', reasons: ['USER_MEDIA', 'AUDIO_PLAYBACK'], justification: 'เล่นเสียงเพลงที่ปรับคีย์แล้ว' });
  }
  const { active } = await toSpeaker({ type: 'key', semis, tabId });
  if (active || !semis) return { ok: true };
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
  return toSpeaker({ type: 'start', streamId, semis, tabId });
}

let last = Promise.resolve(); // ทำทีละคำสั่ง กดรัวๆ จะได้ไม่จับเสียงซ้อน
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.to || m.type !== 'key' || !sender.tab || !Number.isInteger(m.semis) || Math.abs(m.semis) > 6) return false;
  last = last.then(() => setKey(sender.tab.id, m.semis)).catch((e) => ({ error: e.message })).then(reply);
  return true;
});

// Chrome ให้สิทธิ์จับเสียงเฉพาะแท็บที่ผู้ใช้กดปุ่มลัด แล้วหน้าโปรแกรมเป็นคนตัดสินว่าคีย์เป็นเท่าไร
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (!/^http:\/\/localhost:\d+\//.test(tab?.url || '')) return;
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  await chrome.tabs.sendMessage(tab.id, { step: command === 'key-up' ? 1 : -1 });
});
