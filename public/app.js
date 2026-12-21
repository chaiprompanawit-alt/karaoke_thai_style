import { alternates, introSeconds, isKaraoke, isSung, songQuery } from '../lib/rank.js';
import * as Q from './queue.js';
import { createCaster } from './cast.js';
import { createKey, keyText } from './key.js';
import { cheer, makeScore, splitSinger } from './party.js';
import { createTiming, recommend } from './recommend.js';
import { createTube } from './tube.js';
import { createFrameKey, openStore, qrSvg, startRemote } from './tv-remote.js';
import { loadApi, createPlayer, decideFailure, MAX_FAILED_SONGS } from './player.js';

const STORE = 'karaoke.v1';
const RETRY_MS = 30000;
const QUEUE_MS = 5000; // ไม่กดอะไรนานเท่านี้ คิวปิดเอง

const TV = document.documentElement.classList.contains('tv'); // แอป Android TV คุมด้วยมือถือและรีโมททีวี
const SAY = TV ? {
  stopped: 'หยุดอยู่ กด OK หรือเลือกเพลงจากมือถือเพื่อเล่นต่อ',
  emptyQueue: 'ยังไม่มีเพลงจอง สแกนคิวอาร์ด้วยมือถือแล้วเลือกเพลง',
  noSearch: 'ค้นเพลงไม่ได้ เช็กอินเทอร์เน็ตของทีวีแล้วลองใหม่',
  singNow: ' · กด ▶ บนรีโมทเพื่อร้องเลย',
  paused: 'หยุดชั่วคราว กด OK เล่นต่อ',
  fatal: 'YouTube ไม่ยอมเล่น (error 153) ให้ปิดคาราโอเกะแล้วเปิดใหม่',
  noAuto: 'ยังหาเพลงมาเปิดต่อไม่ได้ เช็กอินเทอร์เน็ต (ลองใหม่ใน 30 วินาที)',
} : {
  stopped: 'หยุดอยู่ กด F5 หรือจองเพลงเพื่อเล่นต่อ',
  emptyQueue: 'ยังไม่มีเพลงจอง พิมพ์ชื่อเพลงแล้วกด Enter',
  noSearch: 'ค้นไม่ได้ เช็กอินเทอร์เน็ต หรืออัปเดต yt-dlp แล้วพิมพ์ใหม่',
  singNow: ' · กด F5 เพื่อร้องเลย',
  paused: 'หยุดชั่วคราว กด F6 เล่นต่อ',
  fatal: 'YouTube ไม่ยอมเล่น (error 153) ให้ปิดหน้าต่างนี้แล้วเปิดใหม่ด้วย start.sh',
  noAuto: 'ยังหาเพลงมาเปิดต่อไม่ได้ เช็กอินเทอร์เน็ตหรืออัปเดต yt-dlp (ลองใหม่ใน 30 วินาที)',
};

const memory = TV ? await openStore() : localStorage;

const $ = (id) => document.getElementById(id);
const input = $('q');

let state = load();
let player = null;
let seeds = { artists: [], queries: [] };
let upcoming = null; // เพลงอัตโนมัติที่เตรียมไว้
let preparing = null; // { uid, promise }
let prepareRetry = null;
let stopped = false; // กด F7
let home = 'wait'; // หน้า Home: wait = รอกดปุ่ม | starting = กดแล้ว กำลังหาเพลง | null = เริ่มเพลงแล้ว
let homeWait = false; // กดปุ่มเล่นเพลงรอ ให้เพลงรอมาก่อนเพลงที่จองค้างไว้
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
    const saved = JSON.parse(memory.getItem(STORE));
    if (Array.isArray(saved?.queue) && Array.isArray(saved?.history)) return { ...Q.emptyState(), ...saved };
  } catch { /* ข้อมูลเสีย เริ่มใหม่ */ }
  return Q.emptyState();
}
const save = () => memory.setItem(STORE, JSON.stringify(state));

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

function keepQueue() {
  clearTimeout(queueTimer);
  queueTimer = setTimeout(closeQueue, QUEUE_MS);
}
function setMode(next) {
  mode = next;
  document.body.dataset.mode = next;
  clearTimeout(queueTimer);
  if (next === 'queue') keepQueue();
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
    const meta = el('div', 'meta', `${e.channel} · ${clock(e.duration)}`);
    if (e.singer) meta.prepend(el('span', 'who', e.singer), ' · ');
    body.append(el('div', 'title', e.title), meta);
    li.append(el('span', 'num', String(i + 1)), body);
    li.addEventListener('click', () => clickQueue(i));
    return li;
  });
  if (!rows.length) rows.push(el('li', 'empty', SAY.emptyQueue));
  $('queue').replaceChildren(...rows);
  $('queue').children[queueSel]?.scrollIntoView({ block: 'nearest' });
}

function renderHome() {
  document.body.dataset.home = home || 'off';
  document.body.dataset.auto = !home && (!state.current || state.current.auto) ? 'on' : 'off';
  $('home').hidden = !home;
  const n = state.queue.length;
  $('home-wait').disabled = home === 'starting';
  if (TV) $('home-wait').hidden = !!n && home !== 'starting'; // รีโมทมีปุ่ม OK ปุ่มเดียว เพลงที่จองไว้มาก่อน
  $('home-wait').firstChild.textContent = home === 'starting' ? 'กำลังเปิดเพลง…' : 'เล่นเพลงรอ';
  $('home-queue').hidden = !n || home === 'starting';
  $('home-queue').firstChild.textContent = `ร้องต่อ ${n} เพลงที่จองไว้`;
}

function renderNow() {
  const cur = state.current;
  $('now-title').textContent = cur ? cur.title : home === 'wait' ? 'พร้อมร้องแล้ว' : stopped ? SAY.stopped : halted ? 'รอเล่นต่อ' : 'กำลังหาเพลง…';
  $('now-badge').hidden = !cur?.auto;
  $('now-singer').hidden = !cur?.singer;
  $('now-singer').textContent = cur?.singer || '';
  const next = state.queue[0] || upcoming;
  $('next-title').textContent = next ? next.title : state.current ? 'กำลังเลือกให้…' : '—';
  $('next-badge').hidden = !(next && !state.queue.length);
}

function renderResults() {
  const { q, singer } = splitSinger(input.value);
  if (!input.value.trim()) return;
  const hints = suggestions.filter((s) => s !== q);
  $('suggest').replaceChildren(...(singer ? [el('span', 'who', `คนร้อง: ${singer}`), '  ·  '] : []), hints.length ? `คำแนะนำ: ${hints.join('  ·  ')}` : '');
  let rows;
  if (!q) rows = [el('li', 'empty', 'พิมพ์ชื่อเพลงก่อน แล้วต่อท้ายด้วยชื่อคนร้อง เช่น ทะเลใจ /ต้น')];
  else if (results?.q !== q) rows = [el('li', 'empty', 'กำลังค้น… กด Enter ได้เลย เดี๋ยวจองอันดับแรกให้')];
  else if (results.error) rows = [el('li', 'empty', SAY.noSearch)];
  else if (!results.items.length) rows = [el('li', 'empty', 'ไม่พบเพลง ลองพิมพ์ชื่อศิลปินต่อท้าย')];
  else {
    rows = results.items.slice(0, 5).map((r, i) => {
      const li = el('li', i === resultSel ? 'sel' : '');
      li.append(el('div', 'title', r.title), el('div', 'meta', r.channel), el('div', 'meta', clock(r.duration)));
      li.addEventListener('click', (e) => { resultSel = i; enterSong(e.shiftKey); });
      return li;
    });
  }
  $('results').replaceChildren(...rows);
}

function render() {
  renderHome();
  renderQueue();
  renderNow();
  renderMessage();
}

// ---------- ค้นหา ----------
const tube = TV ? createTube(() => seeds.artists) : null;
async function api(path) {
  if (tube) return tube(path);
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
  if (splitSinger(input.value).q !== q) return; // ผลของคำเก่า ไม่เอามาทับคำใหม่
  results = found;
  resultSel = 0;
  renderResults();
}

let suggestTimer = null;
let searchTimer = null;
let typed = ''; // ชื่อเพลงที่ค้นล่าสุด
function onType() {
  const { q } = splitSinger(input.value);
  const open = !!input.value.trim();
  if (q && q === typed) { // เติมแค่ชื่อคนร้อง ผลค้นและใบที่เลือกไว้คงเดิม
    setMode('search');
    return renderResults();
  }
  typed = q;
  if (!open) input.value = ''; // เคาะวรรคเฉยๆ ไม่ต้องค้างไว้
  clearTimeout(suggestTimer);
  clearTimeout(searchTimer);
  resultSel = 0;
  if (results?.q !== q) results = null;
  if (!q) suggestions = [];
  setMode(open ? 'search' : 'none');
  renderResults();
  if (!q) return;
  suggestTimer = setTimeout(async () => {
    try {
      const d = await api(`/api/suggest?q=${encodeURIComponent(q)}`);
      if (splitSinger(input.value).q === q) { suggestions = d.suggestions; renderResults(); }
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
  const { q, singer } = splitSinger(input.value);
  if (!q) return; // มีแต่ชื่อคนร้อง
  const shown = results?.q === q && results.items?.length ? { items: results.items, index: resultSel } : null;
  if (shown && (state.current || halted)) flyToQueue($('results').children[resultSel]);
  const pending = shown ? null : searchSongs(q);
  pending?.catch(() => {});
  if (pending) notify(`กำลังค้น "${q}" เจอแล้วจะจองให้`);
  clearInput();
  booking = booking.then(async () => {
    try {
      const items = shown ? shown.items : await pending;
      const item = items[shown ? shown.index : 0];
      if (!item) return notify(`ไม่พบเพลง "${q}"`);
      book(Q.makeEntry(item, { alts: alternates(item, items, 3, seeds.artists, q), singer }), next);
    } catch {
      notify(`จอง "${q}" ไม่ได้ ${SAY.noSearch}`);
    }
  });
}

function book(entry, next) {
  state = next ? Q.insertNext(state, entry) : Q.add(state, entry);
  const uid = state.seq;
  stopped = false;
  save();
  if (!state.current && !halted) {
    startNext();
  } else {
    render();
  }
  const label = entry.singer ? `${entry.singer} · ${entry.title}` : entry.title;
  // 0 = ได้เล่นเลย
  const place = state.queue.findIndex((e) => e.uid === uid) + 1;
  if (state.current?.uid === uid) notify(`จองแล้ว เล่นเลย · ${label}`);
  else {
    notify(`จองแล้ว คิวที่ ${place}${state.current?.auto ? SAY.singNow : ''} · ${label}`);
  }
  return place;
}

// การ์ดที่เลือกย่อตัววิ่งโค้งลงไปที่ตัวเลขคิวในแถบล่าง
function flyToQueue(card) {
  if (!card) return;
  const from = card.getBoundingClientRect();
  const chip = $('count');
  const to = chip.getBoundingClientRect();
  const ghost = card.cloneNode(true);
  ghost.classList.add('ghost');
  Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  document.body.append(ghost);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const steps = 24;
  const frames = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const lift = Math.sin(Math.PI * t) * innerHeight * 0.12;
    return {
      transform: `translate(${dx * t}px, ${dy * t * t - lift}px) scale(${1 - 0.85 * t})`,
      opacity: t < 0.85 ? 1 : 1 - (t - 0.85) * 4,
    };
  });
  const land = () => {
    ghost.remove();
    chip.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.5)', color: '#ffc857' }, { transform: 'scale(1)' }], { duration: 400, easing: 'ease-out' });
  };
  ghost.animate(frames, { duration: 850, easing: 'ease-in-out' }).finished.then(land, land);
}

// ---------- เพลงแนะนำช่วงกลางเพลง ----------
const timing = createTiming();
let recs = { uid: null, cards: [], loading: false, retryAt: 0 };
let recsOn = false;

function renderRecs() {
  $('rec-list').replaceChildren(...recs.cards.map((card, i) => {
    const li = el('li', card.booked ? 'booked' : '');
    const img = el('img');
    img.src = `https://i.ytimg.com/vi/${card.id}/mqdefault.jpg`;
    img.alt = '';
    img.onerror = () => { img.style.visibility = 'hidden'; };
    const body = el('div', 'body');
    body.append(el('div', 'title', songQuery(card.title) || card.title), el('div', 'meta', card.booked ? 'จองแล้ว' : `${clock(card.duration)} · ${card.channel}`));
    li.append(el('b', 'num', `F${i + 1}`), img, body);
    li.addEventListener('click', () => bookRec(i));
    return li;
  }));
}

async function loadRecs(cur) {
  const mine = recs;
  mine.loading = true;
  try {
    const { results: list } = await api(`/api/mix?id=${cur.id}`);
    const avoid = [cur, ...state.history, ...state.queue, ...(upcoming ? [upcoming] : [])];
    mine.cards = await recommend(list, avoid, searchSongs, seeds.artists);
  } catch { /* ไม่มีเพลงแนะนำ เพลงยังเล่นต่อได้ */ }
  mine.loading = false;
  mine.retryAt = Date.now() + RETRY_MS;
  if (recs === mine) renderRecs();
}

function tickRecs() {
  const cur = state.current;
  if (recs.uid !== (cur?.uid ?? null)) {
    recs = { uid: cur?.uid ?? null, cards: [], loading: false, retryAt: 0 };
    timing.reset();
  }
  const raw = player?.raw;
  let now = { fetch: false, show: false };
  // ตอนเปลี่ยนคลิป เครื่องเล่นยังบอกเวลาของคลิปเก่าอยู่ครู่หนึ่ง
  if (cur && raw?.getVideoData?.()?.video_id === cur.id) {
    now = timing.tick({ time: raw.getCurrentTime(), duration: raw.getDuration(), ready: recs.cards.length > 0 });
  }
  if (now.fetch && !recs.cards.length && !recs.loading && Date.now() >= recs.retryAt) loadRecs(cur);
  recsOn = now.show;
  document.body.dataset.recs = recsOn ? 'on' : 'off';
}

// ---------- ใกล้จบเพลง บอกเพลงต่อไป ----------
const NEXT_SECONDS = 15;
function tickNext() {
  const cur = state.current;
  const raw = player?.raw;
  const next = state.queue[0] || upcoming;
  let left = 0;
  if (cur && !scoreTimer && raw?.getVideoData?.()?.video_id === cur.id && raw.getDuration() > 60) left = raw.getDuration() - raw.getCurrentTime();
  const on = !!next && left > 0 && left <= NEXT_SECONDS;
  document.body.dataset.next = on ? 'on' : 'off';
  if (!on) return;
  $('up-label').textContent = next.singer ? `${next.singer} เตรียมตัว` : 'เพลงต่อไป';
  $('up-label').className = next.singer ? 'who' : '';
  $('up-title').textContent = songQuery(next.title) || next.title;
}

// ---------- คะแนนท้ายเพลง ----------
const SCORE_STORE = 'karaoke.score';
const SCORE_MS = 7000;
let scoreOn = memory.getItem(SCORE_STORE) !== 'off';
let scoreTimer = null; // มีค่า = คะแนนอยู่บนจอ
let countTimer = null;

function renderScoreToggle() {
  $('score-toggle').setAttribute('aria-checked', String(scoreOn));
  $('score-toggle').lastChild.textContent = scoreOn ? 'เปิด' : 'ปิด';
}
function toggleScore() {
  scoreOn = !scoreOn;
  memory.setItem(SCORE_STORE, scoreOn ? 'on' : 'off');
  renderScoreToggle();
  if (mode === 'queue') keepQueue();
}
function hideScore() {
  clearTimeout(scoreTimer);
  clearInterval(countTimer);
  scoreTimer = null;
  $('score').hidden = true;
}
// ให้คะแนนเฉพาะเพลงที่จองมาร้องและเล่นจนจบ
function songEnded() {
  const cur = state.current;
  if (!scoreOn || !cur || cur.auto) return startNext();
  hideScore();
  const { score, remark } = makeScore();
  $('score-who').textContent = cur.singer ? `${cur.singer} ได้` : 'ได้คะแนน';
  $('score-num').textContent = '0';
  $('score-remark').textContent = '';
  $('score').hidden = false;
  document.body.dataset.next = 'off';
  scoreTimer = setTimeout(() => startNext(), SCORE_MS);
  const started = performance.now();
  countTimer = setInterval(() => {
    const t = Math.min(1, (performance.now() - started) / 1500);
    $('score-num').textContent = String(Math.round(score * (1 - (1 - t) ** 3)));
    if (t < 1) return;
    clearInterval(countTimer);
    $('score-remark').textContent = remark;
    cheer();
  }, 40);
}

function bookRec(i) {
  const card = recs.cards[i];
  if (!recsOn || mode === 'search' || !card || card.booked || recs.uid !== state.current?.uid) return;
  flyToQueue($('rec-list').children[i]);
  const { booked, ...entry } = card;
  card.booked = true;
  renderRecs();
  book(entry, false);
}

// ---------- เล่น ----------
function playCurrent() {
  home = null;
  hideScore();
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

async function startNext(waitSong = false) {
  hideScore();
  if (home) { // เครื่องเล่นยังโหลดไม่เสร็จก็จำไว้ แล้วเริ่มให้ตอนพร้อม
    home = 'starting';
    homeWait = waitSong;
    render();
  }
  if (!player || halted === 'fatal') return;
  const mine = ++turn;
  stopped = false;
  if (state.queue.length && !waitSong) {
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
    setAlert('auto', SAY.noAuto);
    prepareRetry = setTimeout(() => startNext(waitSong), RETRY_MS);
    return;
  }
  setAlert('auto', null);
  state = Q.playAuto(state, entry);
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
  hideScore();
  if (home) home = 'wait';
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
    setAlert('fatal', SAY.fatal);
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
const frameKey = TV ? createFrameKey(() => player?.raw.getIframe()) : null;
const key = createKey({
  ...(TV ? { extension: frameKey.set } : {}),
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

function playQueued(index = queueSel) {
  if (!player || halted === 'fatal' || !state.queue[index]) return;
  turn += 1;
  stopped = false;
  halted = null;
  setAlert('offline', null);
  state = Q.playNow(state, index);
  closeQueue();
  playCurrent();
}

// คลิกแรกเลือก คลิกซ้ำที่เพลงเดิมจึงเล่น กันมือลั่นไปตัดเพลงที่กำลังร้อง
function clickQueue(i) {
  if (mode !== 'queue') return;
  if (i === queueSel) return playQueued();
  queueSel = i;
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
    if (once() && state.current && player && !scoreTimer) notify(player.toggle() ? SAY.paused : 'เล่นต่อ');
  } else if (e.key === 'F7') { if (once()) { stop(); notify('หยุดแล้ว'); } } else if (e.key === 'Home') {
    if (once() && state.current) { hideScore(); player?.restart(); }
  } else if (e.key === 'F8') {
    if (once()) caster.toggle();
  } else if (e.key === 'F9') {
    if (once()) cheer();
  } else if (/^F[123]$/.test(e.key)) {
    if (once()) bookRec(Number(e.key[1]) - 1);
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
    else if (inQueue && !e.shiftKey) playQueued();
    else if (mode === 'none' && home === 'wait') startNext(true);
  } else if (e.key === 'Delete' && inQueue) {
    e.preventDefault();
    removeQueued(queueSel);
  }
}

function removeQueued(index) {
  state = Q.remove(state, index);
  if (queueSel >= state.queue.length) queueSel = state.queue.length - 1;
  save();
  render();
  prepareUpcoming();
}

// ---------- โหมดทีวี: รีโมททีวีและมือถือ ----------
const VOLUME_STORE = 'karaoke.volume';
let volume = Number(memory.getItem(VOLUME_STORE) ?? 100);
let sureKey = null; // ปุ่มที่ต้องกดซ้ำเพื่อยืนยัน กันมือลั่นกลางเพลง
let sureKeyTimer = null;
let qrTimer = null;

function setVolume(value) {
  volume = Math.max(0, Math.min(100, Math.round(Number(value)) || 0));
  memory.setItem(VOLUME_STORE, String(volume));
  player?.raw.setVolume(volume);
}
function sure(name, text) {
  clearTimeout(sureKeyTimer);
  if (sureKey === name) { sureKey = null; return true; }
  sureKey = name;
  sureKeyTimer = setTimeout(() => { sureKey = null; }, 4000);
  notify(text);
  return false;
}
function showQr(on) {
  clearTimeout(qrTimer);
  document.body.dataset.qr = on ? 'on' : 'off';
  if (on) qrTimer = setTimeout(showQr, 20000, false);
}
const running = () => [1, 3].includes(player?.raw.getPlayerState?.()); // เล่นอยู่หรือกำลังโหลด
function pause(want) {
  if (!state.current || !player || scoreTimer) return;
  if (want === undefined || want === running()) {
    if (running()) { player.raw.pauseVideo(); notify(SAY.paused); } else { player.toggle(); notify('เล่นต่อ'); }
  }
}

// เปิดหน้าแรกหรือพักเพลงทิ้งไว้นาน ภาพนิ่งจะไหม้ติดจอทีวี หรี่ลงแต่คิวอาร์ยังสแกนได้
const DIM_MS = 10 * 60 * 1000;
let awakeAt = Date.now();
function wake() { awakeAt = Date.now(); document.body.dataset.dim = 'off'; }
function tickDim() {
  if (running()) wake();
  else if (Date.now() - awakeAt > DIM_MS) document.body.dataset.dim = 'on';
}

// คืน 'exit' เมื่อให้แอปปิดตัว
function tvKey(name) {
  wake();
  const big = document.body.dataset.qr === 'on';
  if (name === 'back') {
    if (big) showQr(false);
    else if (mode === 'queue') closeQueue();
    else if (mode === 'search') clearInput();
    else if (sure('back', 'กดย้อนกลับอีกครั้งเพื่อปิดคาราโอเกะ')) return 'exit';
  } else if (name === 'ok') {
    if (big) showQr(false);
    else if (mode === 'search') enterSong(false);
    else if (mode === 'queue' && queueSel >= 0) playQueued();
    else if (home) { if (home === 'wait') startNext(!state.queue.length); } else if (!state.current || scoreTimer) skip();
    else pause();
  } else if (name === 'up' || name === 'down') {
    if (!big) moveQueue(name === 'up' ? -1 : 1);
  } else if (mode === 'search' && (name === 'left' || name === 'right')) moveResult(name === 'left' ? -1 : 1);
  else if (name === 'left') { if (!home) showQr(!big); } else if (name === 'right') {
    if (!home && (!state.current || scoreTimer || state.current.auto || sure('right', 'กด ▶ อีกครั้งเพื่อข้ามเพลงนี้'))) skip();
  } else if (name === 'next') { if (!home) skip(); } else if (name === 'restart') { if (state.current) { hideScore(); player?.restart(); } } else if (name === 'stop') { if (!home) stop(); } else if (name === 'pause') pause(true);
  else if (name === 'play') { if (home || !state.current) return tvKey('ok'); pause(false); } else if (name === 'toggle') { if (home || !state.current) return tvKey('ok'); pause(); }
  return 'done';
}

const card = (e) => e && { uid: e.uid, id: e.id, title: e.title, channel: e.channel, duration: e.duration, singer: e.singer || '', auto: !!e.auto };
function snapshot() {
  return {
    current: card(state.current) || null,
    queue: state.queue.map(card),
    next: state.queue.length ? null : card(upcoming) || null,
    playing: !!state.current && !!running(),
    home,
    stopped,
    scoring: !!scoreTimer,
    alert: [...alerts.values()][0] || '',
    volume,
    key: key.semis,
    keyReady: !!frameKey?.ready,
    score: scoreOn,
    recs: recs.uid === state.current?.uid ? recs.cards.map((c) => ({ ...card(c), booked: !!c.booked })) : [],
  };
}

const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// คำสั่งอ้างเพลงด้วย uid เสมอ คิวอาจเปลี่ยนไปแล้วตอนที่คำสั่งมาถึง และสองคนกดข้ามพร้อมกันต้องข้ามเพลงเดียว
async function command(cmd) {
  wake();
  const at = state.queue.findIndex((e) => e.uid === cmd.uid);
  const isCurrent = !!state.current && state.current.uid === cmd.uid;
  const singer = text(cmd.singer, 20);
  switch (cmd.type) {
    case 'search': {
      const items = await searchSongs(text(cmd.q, 100));
      return { items: items.slice(0, 12).map(({ id, title, channel, duration }) => ({ id, title, channel, duration })) };
    }
    case 'suggest': return api(`/api/suggest?q=${encodeURIComponent(text(cmd.q, 100))}`);
    case 'book': {
      const q = text(cmd.q, 100);
      const items = await searchSongs(q);
      const item = items.find((i) => i.id === cmd.id);
      if (!item) return { error: 'gone' };
      return { place: book(Q.makeEntry(item, { alts: alternates(item, items, 3, seeds.artists, q), singer }), !!cmd.next) };
    }
    case 'rec': {
      const rec = recs.cards.find((c) => c.id === cmd.id);
      if (!rec || rec.booked) return { error: 'gone' };
      const { booked, ...entry } = rec;
      rec.booked = true;
      renderRecs();
      return { place: book({ ...entry, ...(singer ? { singer } : {}) }, false) };
    }
    case 'start': if (home === 'wait') startNext(!state.queue.length); else if (!state.current) skip(); break;
    case 'skip': if (isCurrent) skip(); break;
    case 'restart': if (isCurrent) { hideScore(); player?.restart(); } break;
    case 'pause': if (isCurrent) pause(!!cmd.on); break;
    case 'stop': if (!home) { stop(); notify('หยุดแล้ว'); } break;
    case 'cheer': cheer(); break;
    case 'volume': setVolume(cmd.value); break;
    case 'key': if (state.current && frameKey?.ready) await key.step(cmd.step > 0 ? 1 : -1); break;
    case 'score': if (scoreOn !== !!cmd.on) toggleScore(); break;
    case 'play': if (at < 0) return { error: 'gone' }; playQueued(at); break;
    case 'remove': if (at < 0) return { error: 'gone' }; removeQueued(at); break;
    case 'move': if (at < 0) return { error: 'gone' }; [state] = Q.move(state, at, cmd.step > 0 ? 1 : -1); save(); render(); break;
    default: return { error: 'unknown' };
  }
  return {};
}

function showAddress({ url, pin }) {
  document.body.dataset.net = url ? 'on' : 'off';
  if (!url) return;
  const code = qrSvg(`http://${url}/#${pin}`);
  for (const node of document.querySelectorAll('.qr')) node.innerHTML = code;
  for (const node of document.querySelectorAll('.qr-url')) node.textContent = url;
  for (const node of document.querySelectorAll('.qr-pin')) node.textContent = pin;
}

// ---------- ปิดโปรแกรม ----------
let sureTimer = null;
function setSure(on) {
  clearTimeout(sureTimer);
  $('power').className = on ? 'sure' : '';
  $('power').lastChild.textContent = on ? 'กดอีกครั้งเพื่อปิด' : 'ปิด';
  if (on) sureTimer = setTimeout(() => setSure(false), 4000);
}
async function powerOff() {
  // มีเพลงเล่นอยู่ต้องกดสองครั้ง กันมือลั่นกลางเพลง
  if (state.current && !$('power').className) return setSure(true);
  setSure(false);
  player?.stop();
  save();
  await fetch('/api/quit', { method: 'POST' }).catch(() => {});
  $('blocked').hidden = false;
  $('blocked').textContent = 'ปิดคาราโอเกะแล้ว ปิดหน้าต่างนี้ได้เลย';
  window.close();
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
  // ต่อเวลาอย่างเดียว ห้ามวาดคิวใหม่ ไม่งั้นแถวที่กำลังคลิกจะหายไปก่อนปล่อยเมาส์
  $('side').addEventListener('mousemove', () => { if (mode === 'queue') keepQueue(); });
  $('count').addEventListener('click', () => (mode === 'queue' ? closeQueue() : setMode('queue')));
  $('home-wait').addEventListener('click', () => startNext(true));
  $('home-queue').addEventListener('click', () => startNext());
  $('cheer').addEventListener('click', cheer);
  $('score-toggle').addEventListener('click', toggleScore);
  renderScoreToggle();
  $('power').addEventListener('click', powerOff);
  if (!TV) new EventSource('/api/alive'); // สายนี้ขาดเมื่อไร เซิร์ฟเวอร์รู้ว่าหน้าต่างปิดแล้วและดับตาม
  $('tv-toggle').addEventListener('click', () => caster.toggle());
  // คลิกวิดีโอแล้วคีย์บอร์ดจะเข้าไปใน iframe ดึงกลับหลังคลิกทำงานเสร็จ (ปุ่มข้ามโฆษณายังกดได้)
  window.addEventListener('blur', () => setTimeout(() => {
    if (document.activeElement?.tagName === 'IFRAME') input.focus();
  }, 400));
  window.addEventListener('mouseup', () => setTimeout(() => input.focus(), 0));
  window.addEventListener('focus', () => input.focus());
  window.addEventListener('online', retryOnline);

  // เพลงที่จองและยังร้องไม่จบกลับไปอยู่หัวคิว ส่วนเพลงอัตโนมัติข้ามไปเลย
  const cut = state.current && !state.current.auto ? [state.current] : [];
  state = { ...state, current: null, queue: [...cut, ...state.queue] };

  setMode('none');
  renderKey(0);
  render();
  input.focus();
  try { seeds = await (await fetch('/seeds.json')).json(); } catch { /* ยังใช้ Mix ได้ */ }
  if (!TV) api('/api/health').then((h) => {
    if (!h.ytdlp) setAlert('ytdlp', 'ไม่พบ yt-dlp หรือใช้งานไม่ได้ ติดตั้งหรืออัปเดต yt-dlp แล้วเปิดใหม่ (ค้นเพลงไม่ได้ เพลงในคิวยังเล่นได้)');
  }).catch(() => {});

  // หาเพลงรอไว้ตั้งแต่อยู่หน้า Home กดปุ่มแล้วเพลงจะขึ้นเร็ว ถ้าหาไม่ได้ค่อยหาใหม่ตอนกด
  const job = { uid: null, promise: pickAutoSong(state.history[0]) };
  preparing = job;
  job.promise.then((entry) => { if (!entry && preparing === job) preparing = null; });

  if (TV) {
    startRemote({ snapshot, handle: command, onAddress: showAddress });
    window.karaokeTv = { key: tvKey };
  }

  const YT = await loadApi(() => setAlert('offline', 'ต่อ YouTube ไม่ได้ เช็กอินเทอร์เน็ต (ลองใหม่ทุก 30 วินาที)'));
  setAlert('offline', null);
  player = await createPlayer(YT, 'player', {
    onEnded: songEnded,
    onError: handleProblem,
    onStall: () => handleProblem('stall'),
    onPlaying,
    ...(TV ? { controls: 0 } : {}), // ไม่มีเมาส์ให้กดปุ่มบนวิดีโอ
  });
  if (TV) setVolume(volume);

  setInterval(() => { tickRecs(); tickNext(); if (TV) tickDim(); }, 1000);
  if (home === 'starting') startNext(homeWait);
}

window.karaoke = {
  get state() { return state; },
  get player() { return player; },
  get upcoming() { return upcoming; },
  get halted() { return halted; },
  get caster() { return caster; },
  get key() { return key; },
  get mode() { return mode; },
  sleepNow() { awakeAt = 0; },
  get recs() { return { ...recs, on: recsOn }; },
  handleProblem,
  songEnded,
};

// มีเครื่องเล่นที่เล่นได้หน้าต่างเดียว (แอปทีวีมีหน้าต่างเดียวอยู่แล้ว)
if (TV) boot();
else navigator.locks.request('karaoke-player', { ifAvailable: true }, async (lock) => {
  if (!lock) {
    $('blocked').hidden = false;
    $('blocked').textContent = 'คาราโอเกะเปิดอยู่อีกหน้าต่างแล้ว กด Enter เพื่อปิดหน้าต่างนี้';
    window.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') window.close(); });
    return;
  }
  boot();
  await new Promise(() => {});
});
