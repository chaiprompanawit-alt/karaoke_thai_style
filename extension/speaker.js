// จับเสียงของแท็บ แปลงคีย์ แล้วเล่นออก ระหว่างนี้ Chrome ปิดเสียงเดิมของแท็บให้เอง
let context = null;
let stream = null;
let shifter = null;
let owner = null;

async function stop() {
  stream?.getTracks().forEach((t) => t.stop());
  await context?.close().catch(() => {});
  context = null; stream = null; shifter = null; owner = null;
}

async function start({ streamId, semis, tabId }) {
  await stop();
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } } });
    context = new AudioContext({ latencyHint: 'interactive' });
    await context.audioWorklet.addModule('key-worklet.js');
    shifter = new AudioWorkletNode(context, 'key-shift', { outputChannelCount: [2] });
    shifter.port.postMessage(semis);
    context.createMediaStreamSource(stream).connect(shifter).connect(context.destination);
    owner = tabId;
    stream.getAudioTracks()[0].onended = stop;
    if (context.state !== 'running') await context.resume();
    return { ok: true, latency: context.baseLatency + context.outputLatency };
  } catch (e) {
    await stop(); // คืนเสียงเดิมให้แท็บ ห้ามปล่อยเงียบ
    return { error: e.message };
  }
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.to !== 'speaker') return false;
  (async () => {
    if (m.type === 'start') return start(m);
    if (!m.semis) { await stop(); return { active: false }; }
    const active = !!stream?.active && owner === m.tabId;
    if (active) shifter.port.postMessage(m.semis);
    return { active };
  })().then(reply);
  return true;
});
