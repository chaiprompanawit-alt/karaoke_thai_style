// หน้าบนทีวี เขียนด้วยไวยากรณ์เก่า เพราะเบราว์เซอร์ทีวีตามหลัง Chrome หลายปี
(function () {
  var video = document.getElementById('screen');
  var note = document.getElementById('note');
  var id = null;
  var pc = null;
  var early = []; // ที่อยู่ที่มาถึงก่อน offer จะตั้งเสร็จ
  var ready = false;

  function show(title, detail) {
    note.className = '';
    document.getElementById('title').textContent = title;
    document.getElementById('detail').textContent = detail || '';
  }
  function send(data) {
    return fetch('/signal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id, data: data }) }).catch(function () {});
  }
  function hangUp() {
    if (pc) { pc.onconnectionstatechange = null; pc.close(); }
    pc = null;
    early = [];
    ready = false;
  }
  function start() {
    var playing = video.play();
    if (!playing) return;
    playing.catch(function (e) {
      if (e.name === 'NotAllowedError') show('กด OK ที่รีโมทเพื่อเริ่ม', 'ทีวีต้องให้กดก่อนหนึ่งครั้งจึงจะมีเสียง');
    });
  }
  function fullscreen() {
    var el = document.documentElement;
    var go = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!go || document.fullscreenElement || document.webkitFullscreenElement) return;
    var r = go.call(el);
    if (r && r.catch) r.catch(function () {});
  }
  // เสียงเพลงต้องเป็นสเตอริโอ ค่าเริ่มต้นของ WebRTC เป็นโมโนสำหรับเสียงพูด
  function stereo(sdp) {
    var m = sdp.match(/a=rtpmap:(\d+) opus\/48000\/2/i);
    if (!m) return sdp;
    return sdp.replace(new RegExp('a=fmtp:' + m[1] + ' ([^\\r\\n]*)'), 'a=fmtp:' + m[1] + ' $1;stereo=1;sprop-stereo=1;maxaveragebitrate=256000');
  }

  function answer(sdp) {
    hangUp();
    var mine = new RTCPeerConnection({ iceServers: [] });
    pc = mine;
    mine.ontrack = function (e) {
      // กันภาพกระตุกตอน Wi-Fi แกว่ง ภาพกับเสียงช้าเท่ากัน
      try { e.receiver.jitterBufferTarget = 150; } catch (err) { /* ทีวีรุ่นเก่าไม่มี */ }
      if (video.srcObject !== e.streams[0]) { video.srcObject = e.streams[0]; start(); }
    };
    mine.onicecandidate = function (e) { if (e.candidate) send({ candidate: e.candidate.toJSON() }); };
    mine.onconnectionstatechange = function () {
      if (pc === mine && mine.connectionState === 'failed') show('ภาพหลุด กำลังต่อใหม่…', 'ถ้าไม่กลับมา ให้กด F8 สองครั้งที่คอมพิวเตอร์');
    };
    mine.setRemoteDescription({ type: 'offer', sdp: sdp }).then(function () {
      ready = true;
      early.forEach(function (c) { mine.addIceCandidate(c).catch(function () {}); });
      early = [];
      return mine.createAnswer();
    }).then(function (a) {
      var local = { type: 'answer', sdp: stereo(a.sdp) };
      return mine.setLocalDescription(local).then(function () { return send({ type: 'answer', sdp: local.sdp }); });
    }).catch(function (e) {
      if (pc !== mine) return;
      show('ทีวีเครื่องนี้รับภาพไม่ได้', e.message);
      send({ error: e.message });
    });
  }

  video.addEventListener('playing', function () { note.className = 'off'; send({ playing: true }); });
  function press() { fullscreen(); if (video.srcObject && video.paused) start(); }
  document.addEventListener('keydown', function (e) { if (e.keyCode === 13) press(); });
  document.addEventListener('click', press);

  if (!window.RTCPeerConnection) {
    show('เบราว์เซอร์ของทีวีเครื่องนี้รับภาพสดไม่ได้', 'ใช้การฉายจอของ Windows แทน: กด Windows + K ที่คอมพิวเตอร์แล้วเลือกทีวี');
    return;
  }
  var events = new EventSource('/events');
  events.onmessage = function (m) {
    var msg = JSON.parse(m.data);
    if (msg.type === 'hello') { id = msg.id; show('กำลังรับภาพจากคอมพิวเตอร์…'); return; }
    if (msg.type !== 'signal') return;
    if (msg.data.type === 'offer') answer(msg.data.sdp);
    else if (msg.data.candidate) {
      if (ready) pc.addIceCandidate(msg.data.candidate).catch(function () {}); else early.push(msg.data.candidate);
    }
  };
  events.onerror = function () {
    hangUp();
    video.srcObject = null;
    show('คอมพิวเตอร์เลิกส่งภาพแล้ว', 'กด F8 ที่คอมพิวเตอร์เพื่อส่งใหม่ หน้านี้จะต่อให้เอง');
    // เบราว์เซอร์บางรุ่นเลิกลองเองเมื่อโดนปฏิเสธ
    if (events.readyState === 2) setTimeout(function () { location.reload(); }, 5000);
  };
}());
