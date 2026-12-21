import { alternates, introSeconds, isKaraoke, isSung, songQuery } from '../lib/rank.js';
import * as Q from './queue.js';
import { createCaster } from './cast.js';
import { createKey, keyText } from './key.js';
import { loadApi, createPlayer, decideFailure, MAX_FAILED_SONGS } from './player.js';

const STORE = 'karaoke.v1';
const RETRY_MS = 30000;
const QUEUE_MS = 8000; // ไม่กดอะไรนานเท่านี้ คิวปิดเอง

const $ = (id) => document.getElementById(id);
const input = $('q');

let state = load();
let player = null;
let seeds = { artists: [], queries: [] };
let upcoming = null; // เพลงอัตโนมัติที่เตรียมไว้
let preparing = null; // { uid, promise }
let prepareRetry = null;
let stopped = false; // กด F7
let halted = null; // 'offline' | 'fatal'
let turn = 0; // เปลี่ยนทุกครั้งที่เริ่มเพลงหรือหยุด ใช้ทิ้งงานเก่าที่มาช้า
let original = null; // สำเนาเพลงปัจจุบันก่อนใช้คลิปสำรอง
let retried = false;
let failedSongs = 0;
let failedBooked = [];
let mode = 'none'; // หน้าต่างที่ลอยอยู่: none | search | queue
let queueTimer = null;
let queueSel = -1;
let results = null; // { q, items } | { q, error }
let resultSel = 0;
let suggestions = [];

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (Array.isArray(saved?.queue) && Array.isArray(saved?.history)) return { ...Q.emptyState(), ...saved };
  } catch { /* ข้อมูลเสีย เริ่มใหม่ */ }
  return Q.emptyState();
}
const save = () => localStorage.setItem(STORE, JSON.stringify(state));

// ---------- ข้อความ ----------
const alerts = new Map();
let notice = null;
let noticeTimer = null;

function notify(text) {
  notice = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice = null; renderMessage(); }, 6000);
  renderMessage();
}
function setAlert(key, text) {
  if (text) alerts.set(key, text); else alerts.delete(key);
  renderMessage();
}
function renderMessage() {
  const alert = [...alerts.values()][0];
  const el = $('msg');
  el.className = alert ? 'alert' : notice ? 'notice' : '';
  el.textContent = alert || notice || '';
}

// ---------- หน้าจอ ----------
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function setMode(next) {
  mode = next;
  document.body.dataset.mode = next;
  clearTimeout(queueTimer);
  if (next === 'queue') queueTimer = setTimeout(closeQueue, QUEUE_MS);
  else queueSel = -1;
  renderQueue();
}
// คำที่พิมพ์ค้างไว้ก่อนเปิดคิวยังอยู่ กลับไปเลือกต่อได้
const closeQueue = () => setMode(input.value.trim() ? 'search' : 'none');

function renderQueue() {
  if (queueSel >= state.queue.length) queueSel = state.queue.length - 1;
  $('queue-title').textContent = `คิวเพลง (${state.queue.length})`;
  $('count').textContent = `คิว ${state.queue.length}`;
  const rows = state.queue.map((e, i) => {
    const li = el('li', i === queueSel ? 'sel' : '');
    const body = el('div', 'body');
    body.append(el('div', 'title', e.title), el('div', 'meta', `${e.channel} · ${clock(e.duration)}`));
    li.append(el('span', 'num', String(i + 1)), body);
    return li;
  });
  if (!rows.length) rows.push(el('li', 'empty', 'ยังไม่มีเพลงจอง พิมพ์ชื่อเพลงแล้วกด Enter'));
  $('queue').replaceChildren(...rows);
  $('queue').children[queueSel]?.scrollIntoView({ block: 'nearest' });
}

function renderNow() {
  const cur = state.current;
  $('now-title').textContent = cur ? cur.title : stopped ? 'หยุดอยู่ กด F5 หรือจองเพลงเพื่อเล่นต่อ' : halted ? 'รอเล่นต่อ' : 'กำลังหาเพลง…';
  $('now-badge').hidden = !cur?.auto;
  const next = state.queue[0] || upcoming;
  $('next-title').textContent = next ? next.title : state.current ? 'กำลังเลือกให้…' : '—';
  $('next-badge').hidden = !(next && !state.queue.length);
}

function renderResults() {
  const q = input.value.trim();
  if (!q) return;
  const hints = suggestions.filter((s) => s !== q);
  $('suggest').textContent = hints.length ? `คำแนะนำ: ${hints.join('  ·  ')}` : '';
  let rows;
  if (results?.q !== q) rows = [el('li', 'empty', 'กำลังค้น… กด Enter ได้เลย เดี๋ยวจองอันดับแรกให้')];
  else if (results.error) rows = [el('li', 'empty', 'ค้นไม่ได้ เช็กอินเทอร์เน็ต หรืออัปเดต yt-dlp แล้วพิมพ์ใหม่')];
  else if (!results.items.length) rows = [el('li', 'empty', 'ไม่พบเพลง ลองพิมพ์ชื่อศิลปินต่อท้าย')];
  else {
    rows = results.items.slice(0, 5).map((r, i) => {
      const li = el('li', i === resultSel ? 'sel' : '');
      li.append(el('div', 'title', r.title), el('div', 'meta', r.channel), el('div', 'meta', clock(r.duration)));
      return li;
    });
  }
  $('results').replaceChildren(...rows);
}

function render() {
  renderQueue();
  renderNow();
  renderMessage();
}

// ---------- ค้นหา ----------
async function api(path) {
  const res = await fetch(path, { signal: AbortSignal.timeout(20000) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || res.status);
  return data;
}

const searches = new Map();
function searchSongs(q) {
  if (!searches.has(q)) {
    const promise = api(`/api/search?q=${encodeURIComponent(q)}`).then((d) => {
      setAlert('ytdlp', null);
      return d.results;
    });
    searches.set(q, promise);
    // จำไว้ 24 ชม. ถ้าล้มเหลวหรือไม่เจอให้ค้นใหม่ได้
    promise.then((r) => setTimeout(() => searches.delete(q), r.length ? 24 * 3600 * 1000 : 0), () => searches.delete(q));
  }
  return searches.get(q);
}

async function showResults(q) {
  let found;
  try { found = { q, items: await searchSongs(q) }; } catch { found = { q, error: true }; }
  if (input.value.trim() !== q) return; // ผลของคำเก่า ไม่เอามาทับคำใหม่
  results = found;
  resultSel = 0;
  renderResults();
}

let suggestTimer = null;
let searchTimer = null;
function onType() {
  const q = input.value.trim();
  if (!q) input.value = ''; // เคาะวรรคเฉยๆ ไม่ต้องค้างไว้
  clearTimeout(suggestTimer);
  clearTimeout(searchTimer);
  resultSel = 0;
  if (results?.q !== q) results = null;
  if (!q) suggestions = [];
  setMode(q ? 'search' : 'none');
  renderResults();
  if (!q) return;
  suggestTimer = setTimeout(async () => {
    try {
      const d = await api(`/api/suggest?q=${encodeURIComponent(q)}`);
      if (input.value.trim() === q) { suggestions = d.suggestions; renderResults(); }
    } catch { /* ไม่มีคำแนะนำก็ได้ */ }
  }, 150);
  searchTimer = setTimeout(() => showResults(q), 500);
}

function clearInput() {
  input.value = '';
  onType();
}

// ---------- จอง ----------
let booking = Promise.resolve(); // จองตามลำดับที่กด Enter แม้ผลค้นมาไม่พร้อมกัน

function enterSong(next) {
  const q = input.value.trim();
  const shown = results?.q === q && results.items?.length ? { items: results.items, index: resultSel } : null;
  const pending = shown ? null : searchSongs(q);
  pending?.catch(() => {});
  if (pending) notify(`กำลังค้น "${q}" เจอแล้วจะจองให้`);
  clearInput();
  booking = booking.then(async () => {
    try {
      const items = shown ? shown.items : await pending;
      const item = items[shown ? shown.index : 0];
      if (!item) return notify(`ไม่พบเพลง "${q}"`);
      book(Q.makeEntry(item, { alts: alternates(item, items, 3, seeds.artists, q) }), next);
    } catch {
      notify(`จอง "${q}" ไม่ได้ ค้นหาไม่สำเร็จ เช็กอินเทอร์เน็ต หรืออัปเดต yt-dlp`);
    }
  });
}

function book(entry, next) {
  state = next ? Q.insertNext(state, entry) : Q.add(state, entry);
  const place = next ? 1 : state.queue.length;
  stopped = false;
  save();
  if (!state.current && !halted) {
    startNext();
    notify(`จองแล้ว เล่นเลย · ${entry.title}`);
  } else {
    render();
    notify(`จองแล้ว คิวที่ ${place}${state.current?.auto ? ' · กด F5 เพื่อร้องเลย' : ''} · ${entry.title}`);
  }
}

// ---------- เล่น ----------
function playCurrent() {
  key.reset(); // คีย์ที่ปรับไว้เป็นของเพลงก่อน
  original = state.current;
  retried = false;
  upcoming = null;
  clearTimeout(prepareRetry);
  save();
  player.load(state.current.id, introSeconds(state.current));
  render();
  prepareUpcoming();
}

async function startNext() {
  if (!player || halted === 'fatal') return;
  const mine = ++turn;
  stopped = false;
  if (state.queue.length) {
    state = Q.advance(state);
    return playCurrent();
  }
  let entry = upcoming;
  upcoming = null;
  if (!entry) {
    // ระหว่างหาเพลง หยุดคลิปเดิมและบอกว่ากำลังหา
    player.stop();
    const waiting = preparing;
    state = { ...state, current: null };
    render();
    entry = await (waiting ? waiting.promise : pickAutoSong(state.history[0]));
    if (waiting && preparing === waiting) preparing = null;
    if (mine !== turn) return; // ผู้ใช้จอง ข้าม หรือหยุดไปแล้ว
    if (waiting && upcoming === entry) upcoming = null;
  }
  if (!entry) {
    save();
    render();
    setAlert('auto', 'ยังหาเพลงมาเปิดต่อไม่ได้ เช็กอินเทอร์เน็ตหรืออัปเดต yt-dlp (ลองใหม่ใน 30 วินาที)');
    prepareRetry = setTimeout(startNext, RETRY_MS);
    return;
  }
  setAlert('auto', null);
  state = Q.advance(state, entry);
  playCurrent();
}

async function pickAutoSong(last) {
  const options = { knownArtists: seeds.artists };
  const wrap = (item, list) => item && Q.makeEntry(item, { auto: true, alts: alternates(item, list.filter(isSung), 3, seeds.artists) });
  const sung = async (q) => (await api(`/api/sung?q=${encodeURIComponent(q)}`)).results;
  if (last) {
    try {
      // Mix ของคลิปคาราโอเกะมีแต่คาราโอเกะ จึงหาต้นฉบับของเพลงนั้นก่อนแล้วใช้ Mix ของต้นฉบับ
      let from = last.id;
      if (isKaraoke(last)) from = (await sung(songQuery(last.title)))[0]?.id;
      const { results: list } = from ? await api(`/api/mix?id=${from}`) : { results: [] };
      const item = Q.pickAuto(list, state.history, { ...options, avoid: state.queue });
      if (item) return wrap(item, list);
    } catch { /* ไปใช้ seeds */ }
  }
  const words = [...seeds.queries].sort(() => Math.random() - 0.5).slice(0, 4);
  for (const word of words) {
    try {
      const list = await sung(word);
      const item = Q.pickAuto(list, state.history, { ...options, avoid: state.queue, random: Math.random });
      if (item) return wrap(item, list);
    } catch {
      return null; // ค้นไม่ได้เลย ไม่ต้องวนต่อ
    }
  }
  return null;
}

// เตรียมเพลงถัดไปตั้งแต่เพลงนี้เริ่ม จอจะได้ไม่ว่างตอนเปลี่ยนเพลง
function prepareUpcoming() {
  const cur = state.current;
  if (!cur || state.queue.length || upcoming || preparing?.uid === cur.uid) return;
  const job = { uid: cur.uid, promise: pickAutoSong(cur) };
  preparing = job;
  job.promise.then((entry) => {
    if (preparing !== job) return;
    preparing = null;
    if (state.current?.uid !== job.uid) return;
    upcoming = entry;
    if (!entry) {
      clearTimeout(prepareRetry);
      prepareRetry = setTimeout(prepareUpcoming, RETRY_MS);
    }
    renderNow();
  });
}

function stop() {
  turn += 1;
  stopped = true;
  clearTimeout(prepareRetry);
  player?.stop();
  state = { ...state, current: null };
  setAlert('auto', null);
  save();
  render();
}

function skip() {
  if (halted === 'fatal') return;
  if (halted === 'offline') return retryOnline();
  startNext();
}

// ---------- เมื่อมีปัญหา ----------
function handleProblem(code) {
  const cur = state.current;
  if (!cur || halted) return;
  const action = decideFailure({ code, retried, alternatesLeft: cur.alts.length, failedSongs, online: navigator.onLine });
  console.warn('ปัญหาการเล่น', code, cur.id, action);
  if (action === 'fatal') {
    halted = 'fatal';
    turn += 1;
    player.stop();
    setAlert('fatal', 'YouTube ไม่ยอมเล่น (error 153) ให้ปิดหน้าต่างนี้แล้วเปิดใหม่ด้วย start.sh');
    render();
  } else if (action === 'retry') {
    retried = true;
    const mine = turn;
    setTimeout(() => { if (mine === turn && state.current) player.load(state.current.id, introSeconds(state.current)); }, 1500);
  } else if (action === 'alternate') {
    state = Q.useAlternate(state);
    retried = false;
    save();
    render();
    notify(`คลิปนี้เล่นไม่ได้ ใช้คลิปสำรองของ ${cur.title}`);
    player.load(state.current.id, introSeconds(state.current));
  } else if (action === 'skip') {
    failedSongs += 1;
    if (!cur.auto) failedBooked.push(original);
    notify(`ข้ามเพลง ${cur.title} เพราะเล่นไม่ได้`);
    startNext();
  } else {
    goOffline();
  }
}

let offlineTimer = null;
function goOffline() {
  halted = 'offline';
  turn += 1;
  clearTimeout(prepareRetry);
  player.stop();
  // เพลงที่จองไว้ต้องไม่หายเพราะเน็ตหลุด
  const back = [...failedBooked, ...(state.current && !state.current.auto ? [original] : [])];
  failedBooked = [];
  state = { ...state, current: null, queue: [...back, ...state.queue] };
  save();
  setAlert('offline', 'ต่อ YouTube ไม่ได้ เช็กอินเทอร์เน็ต (ลองใหม่ทุก 30 วินาที)');
  render();
  clearTimeout(offlineTimer);
  offlineTimer = setTimeout(retryOnline, RETRY_MS);
}

function retryOnline() {
  if (halted !== 'offline') return;
  clearTimeout(offlineTimer);
  if (!navigator.onLine) { offlineTimer = setTimeout(retryOnline, RETRY_MS); return; }
  halted = null;
  failedSongs = MAX_FAILED_SONGS - 1; // ยังพังอีกก็กลับไปรอ ไม่วน
  upcoming = null;
  if (!stopped) startNext();
}

function onPlaying() {
  failedSongs = 0;
  failedBooked = [];
  setAlert('offline', null);
}

// ---------- ส่งขึ้นทีวี ----------
let tvStatus = 'off';
const caster = createCaster(({ status, urls, error }) => {
  const changed = status !== tvStatus;
  const wasOff = tvStatus === 'off';
  tvStatus = status;
  $('tv-info').hidden = status === 'off' || status === 'live';
  $('tv-toggle').setAttribute('aria-checked', String(status !== 'off'));
  $('tv-state').textContent = status === 'off' ? 'ปิด' : 'เปิด';
  $('tv-title').textContent = status === 'live' ? 'กำลังแสดงบนทีวี' : 'รอทีวีต่อเข้ามา';
  $('tv-url').textContent = status === 'live' ? '' : urls.join(' หรือ ');
  if (status === 'starting') $('tv-help').textContent = 'กำลังเตรียม…';
  else if (urls.length) $('tv-help').textContent = 'เปิดเว็บเบราว์เซอร์บนทีวี แล้วพิมพ์ที่อยู่นี้ ทีวีต้องใช้ Wi-Fi เดียวกัน';
  else $('tv-help').textContent = 'ไม่พบ Wi-Fi หรือสายแลน ต่อเครือข่ายก่อนแล้วกด F8 ใหม่';
  if (changed && status === 'live') notify('กำลังแสดงบนทีวี เสียงออกที่ทีวี · กด F8 เพื่อปิด');
  if (error) notify(error);
  if (wasOff !== (status === 'off')) key.reroute(); // เสียงย้ายที่ คีย์ต้องตามไป
});

// ---------- คีย์เพลง ----------
function renderKey(semis) {
  $('key').textContent = keyText(semis);
  $('key').className = semis ? 'chip on' : 'chip';
}
const key = createKey({
  tv: () => (caster.active ? caster.setKey : null),
  onChange: renderKey,
  onError: () => notify('ปรับคีย์ไม่ได้ เพลงเล่นคีย์เดิมต่อ ถ้าลองใหม่แล้วยังไม่ได้ ให้ปิดโปรแกรมแล้วเปิดใหม่'),
});

// ---------- คีย์บอร์ด ----------
function moveResult(delta) {
  const n = results?.items ? Math.min(results.items.length, 5) : 0;
  if (n) resultSel = (resultSel + delta + n) % n;
  renderResults();
}

function moveQueue(delta) {
  const n = state.queue.length;
  if (mode !== 'queue' || queueSel < 0) queueSel = delta > 0 ? 0 : n - 1;
  else if (n) queueSel = (queueSel + delta + n) % n;
  setMode('queue');
}

function onKey(e) {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    // มีส่วนเสริมอยู่ ปุ่มนี้จะไม่มาถึงหน้าเว็บ
    e.preventDefault();
    if (!e.repeat) notify('ยังปรับคีย์ไม่ได้ ต้องติดตั้งส่วนเสริมหนึ่งครั้ง ดูหัวข้อ "ปรับคีย์" ใน README');
    return;
  }
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const inQueue = mode === 'queue' && queueSel >= 0;
  if (mode === 'queue') setMode('queue'); // กดปุ่มอยู่ คิวยังไม่ต้องปิด
  const once = () => { e.preventDefault(); return !e.repeat; };
  if (e.key === 'F5') { if (once()) skip(); } else if (e.key === 'F6') {
    if (once() && state.current && player) notify(player.toggle() ? 'หยุดชั่วคราว กด F6 เล่นต่อ' : 'เล่นต่อ');
  } else if (e.key === 'F7') { if (once()) { stop(); notify('หยุดแล้ว'); } } else if (e.key === 'Home') {
    if (once() && state.current) player?.restart();
  } else if (e.key === 'F8') {
    if (once()) caster.toggle();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    if (mode === 'queue') closeQueue(); else clearInput();
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    const delta = e.key === 'ArrowUp' ? -1 : 1;
    if (!e.shiftKey) moveQueue(delta);
    else if (inQueue) {
      [state, queueSel] = Q.move(state, queueSel, delta);
      save();
      render();
    }
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    if (mode === 'search') moveResult(e.key === 'ArrowLeft' ? -1 : 1);
  } else if (e.key === 'Enter') {
    if (!once()) return;
    if (mode === 'search') enterSong(e.shiftKey);
    else if (inQueue && !e.shiftKey && player && halted !== 'fatal') {
      turn += 1;
      stopped = false;
      halted = null;
      setAlert('offline', null);
      state = Q.playNow(state, queueSel);
      closeQueue();
      playCurrent();
    }
  } else if (e.key === 'Delete' && inQueue) {
    e.preventDefault();
    state = Q.remove(state, queueSel);
    if (queueSel >= state.queue.length) queueSel = state.queue.length - 1;
    save();
    render();
    prepareUpcoming();
  }
}

// ---------- เริ่มโปรแกรม ----------
async function boot() {
  window.addEventListener('keydown', (e) => {
    if (document.activeElement !== input) input.focus();
    onKey(e);
  });
  input.addEventListener('input', onType);
  addEventListener('message', (e) => { // กด Ctrl+↑ ↓ ส่งมาจากส่วนเสริม
    if (e.source === window && e.data?.karaoke === 'key-step' && state.current) key.step(e.data.step > 0 ? 1 : -1);
  });
  $('side').addEventListener('mousemove', () => { if (mode === 'queue') setMode('queue'); });
  $('tv-toggle').addEventListener('click', () => caster.toggle());
  // คลิกวิดีโอแล้วคีย์บอร์ดจะเข้าไปใน iframe ดึงกลับหลังคลิกทำงานเสร็จ (ปุ่มข้ามโฆษณายังกดได้)
  window.addEventListener('blur', () => setTimeout(() => {
    if (document.activeElement?.tagName === 'IFRAME') input.focus();
  }, 400));
  window.addEventListener('mouseup', () => setTimeout(() => input.focus(), 0));
  window.addEventListener('focus', () => input.focus());
  window.addEventListener('online', retryOnline);

  setMode('none');
  renderKey(0);
  render();
  input.focus();
  try { seeds = await (await fetch('/seeds.json')).json(); } catch { /* ยังใช้ Mix ได้ */ }
  api('/api/health').then((h) => {
    if (!h.ytdlp) setAlert('ytdlp', 'ไม่พบ yt-dlp หรือใช้งานไม่ได้ ติดตั้งหรืออัปเดต yt-dlp แล้วเปิดใหม่ (ค้นเพลงไม่ได้ เพลงในคิวยังเล่นได้)');
  }).catch(() => {});

  // หาเพลงแรกไปพร้อมกับโหลดเครื่องเล่น เพลงจะขึ้นเร็วขึ้น
  const resume = state.current && !state.current.auto;
  if (!resume && !state.queue.length) preparing = { uid: null, promise: pickAutoSong(state.history[0]) };

  const YT = await loadApi(() => setAlert('offline', 'ต่อ YouTube ไม่ได้ เช็กอินเทอร์เน็ต (ลองใหม่ทุก 30 วินาที)'));
  setAlert('offline', null);
  player = await createPlayer(YT, 'player', {
    onEnded: startNext,
    onError: handleProblem,
    onStall: () => handleProblem('stall'),
    onPlaying,
  });

  // เปิดใหม่: เพลงที่จองและยังร้องไม่จบให้เริ่มใหม่ ส่วนเพลงอัตโนมัติข้ามไปเลย
  if (state.current && !state.current.auto) { turn += 1; playCurrent(); }
  else { state = { ...state, current: null }; startNext(); }
}

window.karaoke = {
  get state() { return state; },
  get player() { return player; },
  get upcoming() { return upcoming; },
  get halted() { return halted; },
  get caster() { return caster; },
  get key() { return key; },
  get mode() { return mode; },
  handleProblem,
};

// มีเครื่องเล่นที่เล่นได้หน้าต่างเดียว
navigator.locks.request('karaoke-player', { ifAvailable: true }, async (lock) => {
  if (!lock) {
    $('blocked').hidden = false;
    $('blocked').textContent = 'คาราโอเกะเปิดอยู่อีกหน้าต่างแล้ว กด Enter เพื่อปิดหน้าต่างนี้';
    window.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') window.close(); });
    return;
  }
  boot();
  await new Promise(() => {});
});
