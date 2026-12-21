// รีโมทบนมือถือ ไม่เก็บคิวเอง แสดงสภาพที่ทีวีส่งมา และส่งคำสั่งกลับไปเท่านั้น
const $ = (id) => document.getElementById(id);
const PLAY = 'M7 4.5v15l12-7.5z';
const PAUSE = 'M7 5h3v14H7zM14 5h3v14h-3z';

const store = {
  get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* โหมดส่วนตัว ใช้ต่อได้แค่ไม่จำ */ } },
};
let pin = location.hash.slice(1) || store.get('karaoke.pin');
let state = null;
let openUid = null; // เพลงในคิวที่กางปุ่มอยู่
let results = null; // { q, items } | { q, error } | null = ยังไม่ได้ค้น
const booked = new Map(); // id → ข้อความหลังจองแล้ว ล้างเมื่อค้นใหม่

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function button(className, text, onClick) {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

let toastTimer = null;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2600);
}

// ---------- คุยกับทีวี ----------
async function send(cmd) {
  let res;
  try {
    res = await fetch('/api/remote/do', { method: 'POST', headers: { 'x-pin': pin }, body: JSON.stringify(cmd) });
  } catch { throw new Error('ต่อทีวีไม่ได้ เช็กว่าอยู่ Wi-Fi เดียวกันและทีวียังเปิดคาราโอเกะอยู่'); }
  if (res.status === 401) { askPin('รหัสเปลี่ยนไปแล้ว ดูรหัสใหม่บนจอทีวี'); throw new Error('รหัสไม่ถูก'); }
  if (!res.ok) throw new Error('ทีวีไม่ตอบ ลองใหม่อีกครั้ง');
  const data = await res.json();
  if (data.error === 'gone') throw new Error('เพลงนี้ไม่อยู่ในรายการแล้ว');
  if (data.error) throw new Error('ทีวีทำตามคำสั่งไม่ได้ ลองใหม่อีกครั้ง');
  return data;
}
const act = (cmd) => send(cmd).catch((e) => toast(e.message));

let events = null;
let retry = null;
let lostTimer = null;
function lost(text) {
  $('lost').textContent = text || '';
  $('lost').hidden = !text;
}
function connect() {
  clearTimeout(retry);
  events?.close();
  events = new EventSource(`/api/remote/events?pin=${encodeURIComponent(pin)}`);
  events.onopen = () => { clearTimeout(lostTimer); lostTimer = null; lost(); };
  events.onmessage = (m) => { state = JSON.parse(m.data); render(); };
  events.onerror = () => {
    // หลุดแวบเดียวแล้วต่อใหม่เองได้ ยังไม่ต้องบอก
    lostTimer ||= setTimeout(lost, 2500, 'ต่อทีวีไม่ได้ กำลังลองใหม่');
    if (events.readyState === EventSource.CLOSED) retry = setTimeout(enter, 3000);
  };
}

function askPin(message = '') {
  events?.close();
  clearTimeout(retry);
  $('gate').hidden = false;
  $('gate-msg').textContent = message;
}
async function enter(typed = false) {
  if (!pin) return askPin();
  let status = 0;
  try { status = (await fetch('/api/remote/check', { headers: { 'x-pin': pin } })).status; } catch { /* ทีวีปิดอยู่ */ }
  if (status === 401) {
    const wrong = pin;
    pin = '';
    store.set('karaoke.pin', '');
    return askPin(typed || wrong ? 'รหัสไม่ถูก ดูรหัสบนจอทีวีแล้วใส่ใหม่' : '');
  }
  if (!status && typed) return askPin('ต่อทีวีไม่ได้ เช็กว่าอยู่ Wi-Fi เดียวกัน');
  $('gate').hidden = true;
  store.set('karaoke.pin', pin);
  connect();
}
$('gate').addEventListener('submit', (e) => { e.preventDefault(); pin = $('pin').value.trim(); $('pin').value = ''; enter(true); });
addEventListener('hashchange', () => { if (location.hash.length > 1) { pin = location.hash.slice(1); enter(); } });
// มือถือหลับแล้วสายขาด กลับมาเปิดต้องได้ภาพล่าสุดทันที
document.addEventListener('visibilitychange', () => { if (!document.hidden && $('gate').hidden) enter(); });

// ---------- หาเพลง ----------
const singer = () => $('singer').value.trim();
let suggestTimer = null;
let searchTimer = null;
let typedAt = 0;

function onType() {
  const q = $('q').value.trim();
  const mine = ++typedAt;
  clearTimeout(suggestTimer);
  clearTimeout(searchTimer);
  if (!q) { results = null; $('hints').replaceChildren(); return renderSongs(); }
  suggestTimer = setTimeout(async () => {
    const d = await send({ type: 'suggest', q }).catch(() => null);
    if (mine === typedAt && d) renderHints(d.suggestions, q);
  }, 200);
  searchTimer = setTimeout(search, 700);
}
async function search() {
  const q = $('q').value.trim();
  clearTimeout(searchTimer);
  if (!q || (results?.q === q && !results.error)) return;
  const mine = ++typedAt;
  results = { q, loading: true };
  booked.clear();
  renderSongs();
  try { results = { q, ...(await send({ type: 'search', q })) }; } catch (e) { results = { q, error: e.message }; }
  if ($('q').value.trim() !== q && mine !== typedAt) return;
  renderSongs();
}
function renderHints(list, q) {
  $('hints').replaceChildren(...list.filter((s) => s !== q).map((s) => button('', s, () => { $('q').value = s; $('hints').replaceChildren(); $('q').blur(); search(); })));
}

const place = (n) => (n ? `คิวที่ ${n}` : 'เล่นเลย');
async function book(song, make, node) {
  for (const b of node.querySelectorAll('button')) b.disabled = true;
  try {
    const { place: n } = await send({ ...make, singer: singer() });
    booked.set(song.id, place(n));
    toast(n ? `จองแล้ว ${place(n)}` : 'จองแล้ว ขึ้นจอเลย');
  } catch (e) { toast(e.message); }
  renderSongs();
}
function songRow(song, make) {
  const li = el('li');
  const img = el('img');
  img.src = `https://i.ytimg.com/vi/${song.id}/mqdefault.jpg`;
  img.alt = '';
  img.loading = 'lazy';
  img.onerror = () => { img.style.visibility = 'hidden'; };
  const body = el('div', 'body');
  body.append(el('div', 'title', song.title), el('div', 'meta', `${clock(song.duration)} · ${song.channel}`));
  const acts = el('div', 'acts');
  const done = booked.get(song.id) || (song.booked ? 'อยู่ในคิว' : '');
  if (done) acts.append(el('p', 'go done', `จองแล้ว ${done}`));
  else {
    acts.append(button('go', 'จอง', () => book(song, make, li)));
    if (make.type === 'book' && state?.queue.length) acts.append(button('first', 'แซงคิว', () => book(song, { ...make, next: true }, li)));
  }
  li.append(img, body, acts);
  return li;
}
function renderSongs() {
  let rows = [];
  let title = '';
  let blank = '';
  if (results?.loading) blank = 'กำลังค้น…';
  else if (results?.error) blank = results.error;
  else if (results) {
    rows = results.items.map((s) => songRow(s, { type: 'book', q: results.q, id: s.id }));
    if (!rows.length) blank = 'ไม่พบเพลง ลองพิมพ์ชื่อศิลปินต่อท้าย';
  } else if (state?.recs.length) {
    title = 'ร้องเพลงไหนต่อดี';
    rows = state.recs.map((s) => songRow(s, { type: 'rec', id: s.id }));
  } else blank = 'พิมพ์ชื่อเพลง แล้วกดจอง\nเพลงจะขึ้นบนทีวีตามคิว';
  $('list-title').textContent = title;
  $('list-title').hidden = !title;
  $('songs').replaceChildren(...rows);
  $('blank').hidden = !blank;
  $('blank').firstChild.textContent = blank;
}

// ---------- คิว ----------
function renderQueue() {
  const list = state?.queue || [];
  $('queue-title').textContent = `คิวเพลง ${list.length} เพลง`;
  document.querySelector('[data-go="queue"] span').textContent = list.length ? `คิว ${list.length}` : 'คิว';
  const rows = list.map((song, i) => {
    const li = el('li');
    const row = button('row', undefined, () => { openUid = openUid === song.uid ? null : song.uid; renderQueue(); });
    row.setAttribute('aria-expanded', String(openUid === song.uid));
    const body = el('span', 'body');
    const meta = el('span', 'meta', `${song.singer ? ' · ' : ''}${clock(song.duration)} · ${song.channel}`);
    meta.style.display = 'block';
    if (song.singer) meta.prepend(el('b', '', song.singer));
    body.append(el('span', 'title', song.title), meta);
    row.append(el('span', 'num', String(i + 1)), body);
    li.append(row);
    if (openUid === song.uid) {
      const tools = el('div', 'tools');
      const up = button('', 'เลื่อนขึ้น', () => act({ type: 'move', uid: song.uid, step: -1 }));
      const down = button('', 'เลื่อนลง', () => act({ type: 'move', uid: song.uid, step: 1 }));
      up.disabled = i === 0;
      down.disabled = i === list.length - 1;
      tools.append(button('go', 'เล่นเลย', () => act({ type: 'play', uid: song.uid })), up, down, button('', 'ลบ', () => act({ type: 'remove', uid: song.uid })));
      li.append(tools);
    }
    return li;
  });
  if (!rows.length) rows.push(el('li', 'empty', 'ยังไม่มีเพลงในคิว'));
  $('queue-list').replaceChildren(...rows);
}

// ---------- คุมทีวี ----------
let sliding = 0; // ช่วงที่ลากแถบเสียงอยู่ อย่าให้ค่าจากทีวีดึงกลับ
function renderControl() {
  const s = state;
  const cur = s?.current;
  const wait = s?.home === 'wait';
  $('now-img').hidden = !cur;
  if (cur && $('now-img').dataset.id !== cur.id) { $('now-img').dataset.id = cur.id; $('now-img').src = `https://i.ytimg.com/vi/${cur.id}/hqdefault.jpg`; }
  $('now-state').textContent = !s ? 'กำลังต่อทีวี…' : s.alert || (cur ? (s.scoring ? 'กำลังให้คะแนน' : s.playing ? (cur.auto ? 'เปิดให้ฟังรอ' : cur.singer ? `${cur.singer} กำลังร้อง` : 'กำลังร้อง') : 'พักอยู่') : wait ? 'ทีวีพร้อมแล้ว' : s.stopped ? 'หยุดอยู่' : 'กำลังหาเพลง…');
  $('now-title').textContent = cur ? cur.title : wait || s?.stopped ? 'ยังไม่ได้เล่นเพลง' : '';
  const next = s?.queue[0];
  $('now-meta').textContent = next ? `ต่อไป${next.singer ? ` ${next.singer}` : ''}: ${next.title}` : cur ? 'ยังไม่มีเพลงจองต่อ' : '';
  const idle = !cur;
  const playing = !!s?.playing;
  for (const id of ['pause', 'mini-pause']) $(id).querySelector('path').setAttribute('d', playing ? PAUSE : PLAY);
  const label = playing ? 'พักเพลง' : idle ? 'เริ่มเล่น' : 'เล่นต่อ';
  $('pause').lastElementChild.textContent = label;
  $('mini-pause').setAttribute('aria-label', label);
  for (const id of ['pause', 'mini-pause']) $(id).disabled = !s || s.scoring || (idle && !wait && !s.stopped);
  $('restart').disabled = idle;
  $('skip').disabled = idle;
  $('stop').hidden = idle;
  if (Date.now() > sliding && s) $('volume').value = s.volume;
  $('volume-text').textContent = $('volume').value;
  $('key-line').hidden = !s?.keyReady;
  $('key-text').textContent = s?.key ? `${s.key > 0 ? '+' : '−'}${Math.abs(s.key)}` : 'ปกติ';
  $('key-down').disabled = idle || s.key <= -6;
  $('key-up').disabled = idle || s.key >= 6;
  $('score').setAttribute('aria-checked', String(!!s?.score));
  $('mini-title').textContent = cur ? `${cur.singer ? `${cur.singer} · ` : ''}${cur.title}` : $('now-state').textContent;
}
const current = () => state?.current?.uid;
const togglePlay = () => act(state?.current ? { type: 'pause', uid: current(), on: state.playing } : { type: 'start' });
$('pause').addEventListener('click', togglePlay);
$('mini-pause').addEventListener('click', togglePlay);
$('restart').addEventListener('click', () => act({ type: 'restart', uid: current() }));

// ข้ามเพลงที่มีคนร้องอยู่ต้องกดสองครั้ง กันมือลั่น
let sureUid = null;
$('skip').addEventListener('click', () => {
  const cur = state?.current;
  if (!cur) return;
  if (cur.auto || state.scoring || sureUid === cur.uid) { sureUid = null; return act({ type: 'skip', uid: cur.uid }); }
  sureUid = cur.uid;
  setTimeout(() => { sureUid = null; }, 4000);
  toast('มีคนร้องอยู่ กดอีกครั้งเพื่อข้าม');
});
let volumeTimer = null;
$('volume').addEventListener('input', () => {
  sliding = Date.now() + 1500;
  $('volume-text').textContent = $('volume').value;
  volumeTimer ||= setTimeout(() => { volumeTimer = null; act({ type: 'volume', value: Number($('volume').value) }); }, 120);
});
$('key-down').addEventListener('click', () => act({ type: 'key', step: -1 }));
$('key-up').addEventListener('click', () => act({ type: 'key', step: 1 }));
$('cheer').addEventListener('click', () => act({ type: 'cheer' }));
$('score').addEventListener('click', () => act({ type: 'score', on: !state?.score }));
$('stop').addEventListener('click', () => act({ type: 'stop' }));

// ---------- เริ่ม ----------
let seen = '';
function render() {
  // วาดใหม่เฉพาะส่วนที่เปลี่ยน ปุ่มที่นิ้วกำลังกดจะได้ไม่หาย
  const queue = JSON.stringify(state.queue);
  if (queue !== seen) { seen = queue; renderQueue(); }
  const songs = JSON.stringify([state.recs, !!state.queue.length]);
  if (songs !== render.songs) { render.songs = songs; renderSongs(); }
  renderControl();
}
function go(tab) {
  document.body.dataset.tab = tab;
  scrollTo(0, 0);
}
for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => go(b.dataset.go));
$('q').addEventListener('input', onType);
$('search').addEventListener('submit', (e) => { e.preventDefault(); $('q').blur(); search(); });
$('singer').value = store.get('karaoke.singer');
$('singer').addEventListener('input', () => store.set('karaoke.singer', singer()));

renderSongs();
renderQueue();
renderControl();
enter();
