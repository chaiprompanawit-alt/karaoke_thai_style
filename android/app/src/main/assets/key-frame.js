// ใส่ในกรอบเครื่องเล่นของ YouTube ก่อนหน้าเว็บของมันเริ่มทำงาน (แอปเป็นคนใส่ และเติม PitchShifter ให้ที่ PITCH)
// ทำสองอย่าง: เลื่อนคีย์ตามคำสั่งของหน้าคาราโอเกะ และไม่ให้ YouTube เลือกภาพ 4K บนจอที่วาดแค่ 1080p
(() => {
  if (window.top === window) return;
  Object.defineProperty(window, 'devicePixelRatio', { get: () => 1, configurable: true });

  /*PITCH*/
  const HOME = /^http:\/\/localhost:\d+$/;
  const BLOCK = 2048; // เล็กกว่านี้ทีวีช้าๆ เสียงสะดุด ใหญ่กว่านี้เสียงช้ากว่าภาพ
  let chain = null; // { context, video, source, node, shifter }

  // YouTube ไม่ให้โหลดไฟล์ worklet เพิ่ม จึงคำนวณตรงนี้ด้วยตัวเลื่อนเสียงตัวเดียวกัน
  async function build(video) {
    const context = chain?.context || new AudioContext({ latencyHint: 'interactive' });
    await context.resume();
    if (context.state !== 'running') throw new Error('เปิดเสียงไม่ได้');
    const node = context.createScriptProcessor(BLOCK, 2, 2);
    const shifter = new PitchShifter(context.sampleRate);
    const channels = (b) => [b.getChannelData(0), b.getChannelData(1)];
    node.onaudioprocess = (e) => shifter.process(channels(e.inputBuffer), channels(e.outputBuffer));
    // ทำขั้นนี้ท้ายสุด หลังจากนี้เสียงของวิดีโอจะออกทาง context เท่านั้น
    return { context, video, source: context.createMediaElementSource(video), node, shifter };
  }

  async function setKey(semis) {
    const video = document.querySelector('video');
    if (!video) { if (semis) throw new Error('ยังไม่มีวิดีโอ'); return; }
    if (!semis && chain?.video !== video) return; // เสียงยังไม่เคยถูกแตะ
    if (chain?.video !== video) chain = await build(video);
    const { context, source, node, shifter } = chain;
    source.disconnect();
    node.disconnect();
    if (semis) {
      shifter.ratio = 2 ** (semis / 12);
      source.connect(node).connect(context.destination);
    } else source.connect(context.destination);
    await context.resume();
  }

  addEventListener('message', async (e) => {
    if (e.source !== window.parent || !HOME.test(e.origin) || e.data?.karaoke !== 'key') return;
    let error;
    try { await setKey(Number(e.data.semis) || 0); } catch (x) { error = String(x?.message || x); }
    window.parent.postMessage({ karaoke: 'key-reply', id: e.data.id, error }, e.origin);
  });
  const hello = () => { if (window.AudioContext) window.parent.postMessage({ karaoke: 'key-ready' }, '*'); };
  addEventListener('load', hello);
})();
