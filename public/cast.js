// ส่งทั้งหน้าโปรแกรม (วิดีโอ คิว ช่องพิมพ์ และเสียง) ไปที่เบราว์เซอร์ของทีวีด้วย WebRTC

// WebRTC เริ่มที่ 300 kbps แล้วค่อยไต่ขึ้น ภาพช่วงแรกจึงกระตุก ใน Wi-Fi บ้านให้เริ่มที่ 4 Mbps เลย
export function startFast(sdp) {
  const [head, ...media] = sdp.split(/(?=^m=)/m);
  return [head, ...media.map((m) => (m.startsWith('m=video') ? m.replace(/^(a=fmtp:\d+ (?!apt=)[^\r\n]*)/gm, '$1;x-google-start-bitrate=4000') : m))].join('');
}

export const LOST_MS = 60000; // ทีวีหลุดนานเท่านี้จึงเลิกส่ง เสียงจะได้กลับมาออกคอมพิวเตอร์

// onChange({ status: 'off' | 'starting' | 'waiting' | 'live', urls, error })
export function createCaster(onChange) {
  let stream = null;
  let events = null;
  let urls = null; // null = เซิร์ฟเวอร์ยังเปิดพอร์ตไม่เสร็จ
  let lostTimer = null;
  let starting = false;
  let shift = null; // { context, node, track } เสียงที่ปรับคีย์แล้ว มีเฉพาะตอนคีย์ไม่ปกติ
  const peers = new Map(); // id -> { pc, live, early, ready }

  const post = (id, data) => fetch('/api/cast/signal', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, data }),
  }).catch(() => {});

  const isLive = () => [...peers.values()].some((p) => p.live);
  function report() {
    if (!stream) return;
    onChange({ status: isLive() ? 'live' : urls ? 'waiting' : 'starting', urls: urls || [] });
  }

  function drop(id) {
    const peer = peers.get(id);
    if (!peer) return;
    const wasLive = isLive();
    peers.delete(id);
    peer.pc.close();
    if (wasLive && !isLive()) {
      clearTimeout(lostTimer);
      lostTimer = setTimeout(() => stop('ทีวีหลุดไปเกิน 1 นาที เลิกส่งแล้ว กด F8 เพื่อส่งใหม่'), LOST_MS);
    }
    report();
  }

  const audioTrack = () => shift?.track || stream.getAudioTracks()[0];
  function endShift() {
    shift?.context.close().catch(() => {});
    shift = null;
  }
  async function setKey(semis) {
    if (!stream) return;
    if (semis && !shift) {
      const from = stream;
      const context = new AudioContext({ latencyHint: 'interactive' });
      await context.audioWorklet.addModule('/key-worklet.js');
      if (stream !== from) { context.close(); return; } // เลิกแชร์ไประหว่างเตรียม
      const node = new AudioWorkletNode(context, 'key-shift', { outputChannelCount: [2] });
      const out = context.createMediaStreamDestination();
      context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(node).connect(out);
      shift = { context, node, track: out.stream.getAudioTracks()[0] };
    }
    if (semis) shift.node.port.postMessage(semis);
    const old = shift;
    if (!semis) shift = null;
    for (const { pc } of peers.values()) {
      const sender = pc.getSenders().find((x) => x.track?.kind === 'audio');
      if (sender && sender.track !== audioTrack()) await sender.replaceTrack(audioTrack());
    }
    if (!semis) old?.context.close().catch(() => {});
  }

  function preferH264(pc) {
    // ทีวีส่วนใหญ่มีชิปถอด H.264 ภาพจึงลื่นกว่า ถ้าทีวีไม่รับจะตกไปใช้ตัวอื่นเอง
    const codecs = RTCRtpReceiver.getCapabilities('video')?.codecs;
    const sender = pc.getTransceivers().find((t) => t.sender.track?.kind === 'video');
    if (!codecs || !sender?.setCodecPreferences) return;
    const h264 = codecs.filter((c) => /h264/i.test(c.mimeType));
    sender.setCodecPreferences([...h264, ...codecs.filter((c) => !h264.includes(c))]);
  }

  async function call(id) {
    drop(id);
    const pc = new RTCPeerConnection({ iceServers: [] });
    const peer = { pc, live: false, early: [], ready: false };
    peers.set(id, peer);
    for (const track of [...stream.getVideoTracks(), audioTrack()]) pc.addTrack(track, stream);
    preferH264(pc);
    for (const sender of pc.getSenders()) {
      const p = sender.getParameters();
      if (!p.encodings?.length) continue;
      p.encodings[0].maxBitrate = sender.track.kind === 'video' ? 8_000_000 : 256_000;
      if (sender.track.kind === 'video') p.degradationPreference = 'maintain-resolution';
      await sender.setParameters(p).catch(() => {});
    }
    pc.onicecandidate = (e) => { if (e.candidate) post(id, { candidate: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState !== 'failed' || peers.get(id) !== peer) return;
      if (events) call(id).catch((e) => console.warn('ต่อทีวีใหม่ไม่ได้', e)); // หน้าทีวียังเปิดอยู่ โทรใหม่
    };
    await pc.setLocalDescription(await pc.createOffer());
    post(id, { type: 'offer', sdp: pc.localDescription.sdp });
  }

  async function onSignal(id, data) {
    const peer = peers.get(id);
    if (!peer) return;
    if (data.type === 'answer') {
      await peer.pc.setRemoteDescription({ type: 'answer', sdp: startFast(data.sdp) });
      peer.ready = true;
      for (const c of peer.early.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
    } else if (data.candidate) {
      if (peer.ready) await peer.pc.addIceCandidate(data.candidate).catch(() => {}); else peer.early.push(data.candidate);
    } else if (data.playing) {
      peer.live = true;
      clearTimeout(lostTimer);
      report();
    } else if (data.error) {
      stop('ทีวีเครื่องนี้รับภาพไม่ได้');
    }
  }

  function stop(error = null) {
    clearTimeout(lostTimer);
    events?.close();
    events = null;
    for (const { pc } of peers.values()) pc.close();
    peers.clear();
    endShift();
    const old = stream;
    stream = null;
    old?.getTracks().forEach((t) => t.stop());
    urls = null;
    onChange({ status: 'off', urls: [], error });
  }

  // ต้องเรียกจากการกดปุ่ม ไม่งั้นเบราว์เซอร์ไม่ให้จับภาพ
  async function start() {
    if (stream || starting) return;
    starting = true;
    let captured;
    try {
      captured = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } },
        audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
      });
    } catch (e) {
      console.warn('จับภาพไม่ได้', e);
      onChange({ status: 'off', urls: [], error: 'จับภาพหน้าจอไม่ได้ กด F8 แล้วเลือกแท็บคาราโอเกะ' });
      return;
    } finally { starting = false; }
    stream = captured;
    const [video] = stream.getVideoTracks();
    video.contentHint = 'motion';
    video.onended = () => { if (stream === captured) stop(); }; // กดหยุดแชร์จากแถบของเบราว์เซอร์
    if (!stream.getAudioTracks().length) return stop('ไม่ได้แชร์เสียงมาด้วย กด F8 ใหม่แล้วติ๊กแชร์เสียง');
    report();
    events = new EventSource('/api/cast/events');
    events.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.type === 'ready') { urls = msg.urls; report(); }
      else if (msg.type === 'error') stop(`ส่งขึ้นทีวีไม่ได้ ${msg.message}`);
      else if (msg.type === 'tv') call(msg.id).catch((e) => console.warn('ต่อทีวีไม่ได้', e));
      else if (msg.type === 'bye') drop(msg.id);
      else if (msg.type === 'signal') onSignal(msg.id, msg.data).catch((e) => console.warn('สัญญาณจากทีวีใช้ไม่ได้', e));
    };
  }

  return { setKey, toggle: () => (stream ? stop() : start()), get active() { return !!stream; }, get peers() { return peers; }, get stream() { return stream; } };
}
