/* Зараз — a to-do list that works on the feeling, not the list.
   Everything lives in localStorage first and syncs to a Google Sheet through
   an Apps Script web app when one is configured (see README.md). */
'use strict';
(() => {
const DAY = 864e5, HOUR = 36e5, MIN = 6e4;
const KEY = 'zaraz-v1', SESSION_KEY = 'zaraz-session';
const FEELS = [[1, 'fine'], [2, 'meh'], [3, 'ugh'], [4, 'dread']];
const FEEL_WORD = Object.fromEntries(FEELS);
const IMPORTANCE = { 1: 'nice to do', 2: 'matters', 3: 'matters a lot' };
const SIZES = { quick: 'quick', hours: 'an hour or two', days: 'days of work', ongoing: 'ongoing' };
const SIZE_DAYS = { quick: 0, hours: 0.5, days: 2, ongoing: 0 };
const SLICES = [2, 5, 10, 25];
const THEMES = ['academia', 'cottagecore', 'cyberpunk', 'flat', 'ide', 'kid', 'newspaper', 'zen', 'swing', 'swave', 'noir', 'aero', 'hutsul'];
const THEME_FONTS = {
  academia: 'family=Cormorant+Garamond:wght@400;600&family=Dancing+Script:wght@600',
  cottagecore: 'family=Homemade+Apple&family=Cinzel:wght@600&family=Cormorant+Garamond:wght@400;600',
  cyberpunk: 'family=Audiowide&family=Sixtyfour+Convergence',
  flat: 'family=Raleway:wght@400;600&family=Bebas+Neue',
  ide: 'family=Space+Mono:wght@400;700',
  kid: 'family=Edu+AU+VIC+WA+NT+Guides:wght@400;600&family=Fredericka+the+Great',
  newspaper: 'family=Raleway:wght@400;600&family=Italiana&family=UnifrakturMaguntia',
  zen: 'family=Raleway:wght@200;400;600&family=Nanum+Brush+Script',
  swing: 'family=Cormorant+Garamond:wght@400;600&family=Space+Mono&family=Limelight',
  swave: 'family=Roboto:wght@400;500&family=Orbitron:wght@600',
  noir: 'family=Special+Elite&family=Bebas+Neue',
  aero: 'family=Nunito:wght@300;400;700;800',
  hutsul: 'family=Ruslan+Display&family=Lora:wght@400;600&family=PT+Sans:wght@400;700'
};
const TASK_FIELDS = ['id', 'text', 'firstStep', 'importance', 'size', 'due', 'milestone', 'snoozeUntil', 'cooldownUntil',
  'plan', 'bundle', 'notes', 'status', 'created', 'updated', 'lastWorked', 'doneAt', 'starts', 'skips', 'minutes'];
const TASK_NUM = ['importance', 'snoozeUntil', 'cooldownUntil', 'created', 'updated', 'lastWorked', 'doneAt', 'starts', 'skips', 'minutes'];
const LOG_FIELDS = ['id', 'ts', 'local', 'session', 'taskId', 'taskText', 'type', 'reason', 'feelBefore', 'feelAfter',
  'minutes', 'theme', 'sticker', 'note'];

const REASONS = [
  { id: 'lost', title: 'Lost', sub: "I don't know where to start" },
  { id: 'big', title: 'Overwhelmed', sub: "It's too big" },
  { id: 'bored', title: 'Bored', sub: "It's tedious" },
  { id: 'dread', title: 'Dread', sub: 'Something about it makes me anxious' },
  { id: 'far', title: 'Unbothered', sub: "It's not due for ages" },
  { id: 'context', title: 'Wrong moment', sub: 'Not here, not now' },
  { id: 'pulled', title: 'Distracted', sub: 'Something else is pulling at me' }
];
const KIND = [
  'Dread is a forecast. Your forecasts run gloomy.',
  "You don't have to feel ready. You only have to start badly.",
  'Two minutes of a bad version beats an hour of dreading the good one.',
  "Nobody's grading this part.",
  'The feeling is real. It is also not in charge.',
  'Make it worse on purpose. Fixing is easier than starting.'
];
const BUNDLES = ['a good playlist', 'a podcast', 'coffee first', 'at a café', 'body double (Claude counts)'];

/* ── State ─────────────────────────────────────────────────── */
const blank = () => ({
  tasks: {}, log: [], dirty: [], pending: [],
  settings: { url: '', token: '', logCount: 0, lastSync: 0, sound: true },
  ui: { view: 'now', pick: null, pickedAt: 0, slice: 5, feel: null, debrief: null, lastTheme: '' }
});
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.tasks) {
      const b = blank();
      return Object.assign(b, s, { settings: Object.assign(b.settings, s.settings), ui: Object.assign(b.ui, s.ui) });
    }
  } catch (e) { /* start fresh */ }
  return blank();
}
let S = load();
let session = (() => { try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch (e) { return null; } })();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Could not save on this device: ' + e.message); }
}
function saveSession() {
  try { session ? localStorage.setItem(SESSION_KEY, JSON.stringify(session)) : localStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
}

const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r1 = x => Math.round(x * 10) / 10;
const r2 = x => Math.round(x * 100) / 100;
const pickOne = a => a[Math.floor(Math.random() * a.length)];

function newTask(text, extra = {}) {
  const now = Date.now();
  const t = Object.assign({
    id: uid('t'), text: text.trim(), firstStep: '', importance: 2, size: 'hours', due: '', milestone: '',
    snoozeUntil: 0, cooldownUntil: 0, plan: '', bundle: '', notes: '', status: 'active',
    created: now, updated: now, lastWorked: 0, doneAt: 0, starts: 0, skips: 0, minutes: 0
  }, extra);
  S.tasks[t.id] = t; markDirty(t.id); logEvent('add', t);
  return t;
}
function updateTask(t, patch) {
  Object.assign(t, patch);
  t.updated = Math.max(Date.now(), (t.updated || 0) + 1);
  markDirty(t.id);
}
function markDirty(id) { if (!S.dirty.includes(id)) S.dirty.push(id); }
function logEvent(type, t, extra = {}) {
  const now = new Date();
  const e = Object.assign({
    id: uid('e'), ts: now.toISOString(), local: localStamp(now), session: session ? session.id : '',
    taskId: t ? t.id : '', taskText: t ? t.text : '', type, reason: '', feelBefore: '', feelAfter: '',
    minutes: '', theme: '', sticker: '', note: ''
  }, extra);
  S.log.push(e); S.pending.push(e.id);
  return e;
}
function commit() { save(); render(); scheduleSync(); }

/* ── Dates ─────────────────────────────────────────────────── */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localStamp = d => `${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
function endOfDay(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 23, 59, 59, 999).getTime(); }
function addDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); }
function nextDow(dow) { const d = new Date(); let k = (dow - d.getDay() + 7) % 7; if (k === 0) k = 7; d.setDate(d.getDate() + k); return ymd(d); }
function at(dayOffset, hour) { const d = new Date(); d.setDate(d.getDate() + dayOffset); d.setHours(hour, 0, 0, 0); return d.getTime(); }
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function relDay(s) {
  const n = Math.round((endOfDay(s) - endOfDay(ymd(new Date()))) / DAY);
  if (n === 0) return 'today'; if (n === 1) return 'tomorrow'; if (n === -1) return 'yesterday';
  const d = new Date(endOfDay(s));
  if (n > 1 && n < 7) return WD[d.getDay()];
  if (n < 0 && n > -7) return `${-n} days ago`;
  return `${MO[d.getMonth()]} ${d.getDate()}`;
}
function relTime(ms) {
  const d = new Date(ms), today = ymd(new Date());
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return ymd(d) === today ? `today ${time}` : `${relDay(ymd(d))} ${time}`;
}

/* ── The scheduler ─────────────────────────────────────────────
   score = importance × (1 + aging + pressure) × cooldown
   · importance: 1, 2 or 3.
   · aging: +0.1 for every day since you last worked on it (max +3), so
     nothing important-but-quiet starves at the back of the queue.
   · pressure: 2 / (1 + slack days), where slack = days left before the
     due date (or your fake nearer deadline) minus the work it needs.
     Capped at 2, and it never grows past the deadline: overdue things
     don't get louder, they get swept.
   · cooldown: ×0.25 for three hours after you skip without a fix.
   Urgency multiplies importance instead of adding to it, so a trivial task
   with a deadline can't elbow out an important one.
   The pick is shuffled among near-ties (within 80% of the best score). */
function effectiveDue(t) {
  if (t.size === 'ongoing') return '';
  const ds = [t.due, t.milestone].filter(Boolean).sort();
  return ds[0] || '';
}
function breakdown(t, now = Date.now()) {
  const I = Number(t.importance) || 2;
  const since = t.lastWorked || t.created || now;
  const waiting = Math.max(0, (now - since) / DAY);
  const aging = Math.min(0.1 * waiting, 3);
  const due = effectiveDue(t);
  let pressure = 0, slack = null;
  if (due) {
    slack = (endOfDay(due) - now) / DAY - (SIZE_DAYS[t.size] ?? 0.5);
    pressure = 2 / (1 + Math.max(slack, 0));
  }
  const cool = t.cooldownUntil > now ? 0.25 : 1;
  return { I, waiting, aging, due, slack, pressure, cool, score: I * (1 + aging + pressure) * cool };
}
const eligible = (t, now = Date.now()) => t.status === 'active' && !(t.snoozeUntil > now);
function ranked(now = Date.now()) {
  return Object.values(S.tasks).filter(t => eligible(t, now))
    .map(t => ({ t, b: breakdown(t, now) })).sort((a, b) => b.b.score - a.b.score);
}
function pickNext(exclude) {
  let list = ranked();
  if (exclude && list.length > 1) list = list.filter(x => x.t.id !== exclude);
  if (!list.length) return null;
  const best = list[0].b.score;
  const cands = list.filter(x => x.b.score >= 0.8 * best);
  let roll = Math.random() * cands.reduce((s, x) => s + x.b.score, 0);
  for (const x of cands) { roll -= x.b.score; if (roll <= 0) return x.t; }
  return cands[0].t;
}
function repick(exclude) {
  const t = pickNext(exclude);
  S.ui.pick = t ? t.id : null; S.ui.pickedAt = Date.now(); S.ui.slice = 5; S.ui.feel = null;
  return t;
}
function currentPick() {
  const t = S.ui.pick && S.tasks[S.ui.pick];
  if (t && eligible(t) && Date.now() - S.ui.pickedAt < HOUR) return t;
  const n = repick(); save(); return n;
}
function shownTask() { const t = S.ui.pick && S.tasks[S.ui.pick]; return t && eligible(t) ? t : currentPick(); }
function cooldown(t) { updateTask(t, { cooldownUntil: Date.now() + 3 * HOUR }); repick(t.id); }

/* ── Themes, sound, wake lock ──────────────────────────────── */
const loadedFonts = new Set();
let fxTheme = null;
const calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function setFx(name) {
  // A layer of atmosphere behind (or, for noir, over) the page. Never clickable.
  if (name === fxTheme) return;
  fxTheme = name;
  const fx = $('#fx'); if (!fx) return;
  fx.innerHTML = '';
  if (name === 'noir') fx.innerHTML = '<div class="blinds"></div><div class="sweep"></div><div class="grain"></div><div class="vignette"></div>';
  if (name === 'aero' && !calm) {
    for (let i = 0; i < 14; i++) {
      const b = document.createElement('span'), size = 14 + Math.random() * 60;
      b.className = 'bubble';
      b.style.cssText = `left:${Math.random() * 100}%;width:${size}px;height:${size}px;--d:${14 + Math.random() * 16}s;--delay:${-Math.random() * 30}s;--sway:${(Math.random() * 80 - 40).toFixed(0)}px`;
      fx.appendChild(b);
    }
  }
}
function typeOut(el) {
  // Noir only: the task types itself onto the case file when a slice starts.
  if (!el || calm) return;
  const text = el.textContent; el.textContent = '';
  const step = Math.max(12, Math.min(40, 1100 / text.length));
  let i = 0;
  const go = () => { el.textContent = text.slice(0, ++i); if (i < text.length) setTimeout(go, step); };
  go();
}
function applyTheme(name) {
  document.body.dataset.theme = name || '';
  setFx(name || '');
  if (name && THEME_FONTS[name] && !loadedFonts.has(name)) {
    loadedFonts.add(name);
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = `https://fonts.googleapis.com/css2?${THEME_FONTS[name]}&display=swap`;
    document.head.appendChild(l);
  }
}
function randomTheme() {
  const choices = THEMES.filter(x => x !== S.ui.lastTheme);
  const th = pickOne(choices); S.ui.lastTheme = th; return th;
}
let audio = null;
function primeAudio() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) { audio = null; }
}
function chime() {
  if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
  if (!S.settings.sound || !audio) return;
  const t0 = audio.currentTime;
  [[659.3, 0], [987.8, .18]].forEach(([hz, dt]) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine'; o.frequency.value = hz; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.25, t0 + dt + .02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 1.1); o.start(t0 + dt); o.stop(t0 + dt + 1.2);
  });
}
let wake = null;
async function holdWake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); }
    if (!on && wake) { await wake.release(); wake = null; }
  } catch (e) { wake = null; }
}

/* ── Stickers ──────────────────────────────────────────────── */
const STICKERS = window.ZARAZ_STICKERS || [];
const ODDS = { slice: { common: .7, uncommon: .24, rare: .06 }, done: { common: .5, uncommon: .35, rare: .15 } };
function stickerCounts() {
  const c = {};
  for (const e of S.log) if (e.type === 'sticker' && e.sticker) c[e.sticker] = (c[e.sticker] || 0) + 1;
  return c;
}
function awardSticker(t, why) {
  if (!STICKERS.length) return null;
  const odds = ODDS[why] || ODDS.slice;
  let roll = Math.random(), tier = 'common';
  for (const k of ['rare', 'uncommon', 'common']) { if (roll < odds[k]) { tier = k; break; } roll -= odds[k]; }
  const pool = STICKERS.filter(s => s.rarity === tier);
  const s = pickOne(pool.length ? pool : STICKERS);
  const isNew = !stickerCounts()[s.id];
  logEvent('sticker', t, { sticker: s.id, reason: why });
  return { id: s.id, isNew };
}
function stickerImg(s, cls = '') {
  const src = stickerSrc(s);
  const img = `<img src="${src}" alt="${esc(s.name)}" class="${cls}">`;
  return s.rarity === 'rare' ? `<span class="foil" style="--mask:url('${src}')">${img}</span>` : img;
}

/* ── Sessions (slices) ─────────────────────────────────────── */
function startSlice(t, minutes, feelBefore, keepGoing) {
  primeAudio();
  const theme = randomTheme();
  session = { id: uid('s'), taskId: t.id, start: Date.now(), sliceMin: minutes, feelBefore: feelBefore || '', theme };
  saveSession();
  updateTask(t, { starts: (t.starts || 0) + 1, cooldownUntil: 0 });
  logEvent('start', t, { feelBefore: feelBefore || '', minutes, theme, reason: keepGoing ? 'keep-going' : '' });
  S.ui.view = 'run'; S.ui.debrief = null;
  holdWake(true);
  commit();
}
function endSlice(kind) {
  if (!session) return;
  const t = S.tasks[session.taskId];
  const elapsed = (Date.now() - session.start) / MIN;
  const minutes = r1(Math.max(0, kind === 'timer' ? Math.min(elapsed, session.sliceMin) : elapsed));
  const sess = session;
  if (t) updateTask(t, { minutes: r1((t.minutes || 0) + minutes), lastWorked: (kind !== 'stop' || minutes >= 1) ? Date.now() : t.lastWorked });
  logEvent(kind === 'stop' ? 'stop' : 'slice', t, { minutes, feelBefore: sess.feelBefore, theme: sess.theme, reason: kind });
  let st = null;
  if (kind === 'timer') st = awardSticker(t, 'slice');
  if (kind === 'done' && t) { completeTask(t); st = awardSticker(t, 'done'); }
  session = null; saveSession(); holdWake(false);
  if (kind === 'stop') {
    S.ui.view = 'now'; repick(); toast(pickOne(['Stopped. Starting still counts.', 'Stopped. You showed up, which was the hard part.', 'Fine. It will keep.']));
  } else {
    S.ui.view = 'debrief';
    S.ui.debrief = { kind, taskId: t && t.id, sessionId: sess.id, theme: sess.theme, feelBefore: sess.feelBefore, feelAfter: null, sticker: st && st.id, isNew: st && st.isNew };
    if (kind === 'timer') chime();
  }
  commit();
}
function completeTask(t) {
  if (t.size === 'ongoing') {
    updateTask(t, { snoozeUntil: at(1, 4), lastWorked: Date.now() });
    logEvent('done', t, { reason: 'for-today' });
  } else {
    updateTask(t, { status: 'done', doneAt: Date.now(), lastWorked: Date.now() });
    logEvent('done', t);
  }
}

/* ── Rendering ─────────────────────────────────────────────── */
const $ = s => document.querySelector(s);
const main = $('#main');
let tickTimer = null, renderedView = null;
function render() {
  // Keep anything typed but not yet saved when the same screen redraws
  // (switching apps on a phone triggers a redraw on return).
  const typed = {};
  if (renderedView === S.ui.view) main.querySelectorAll('input[id], textarea[id]').forEach(el => { if (el.type !== 'file') typed[el.id] = el.value; });
  if (session) S.ui.view = 'run';
  if (S.ui.view === 'run' && !session) S.ui.view = 'now';
  if (S.ui.view === 'debrief' && !S.ui.debrief) S.ui.view = 'now';
  const v = S.ui.view;
  applyTheme(v === 'run' ? session.theme : v === 'debrief' ? S.ui.debrief.theme : (S.ui.peek || ''));
  document.querySelectorAll('nav button[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v || (v !== 'run' && v !== 'debrief' ? false : b.dataset.view === 'now')));
  clearInterval(tickTimer);
  document.title = 'Зараз';
  ({ now: viewNow, run: viewRun, debrief: viewDebrief, queue: viewQueue, stickers: viewStickers, grave: viewGrave, settings: viewSettings }[v] || viewNow)();
  for (const [id, value] of Object.entries(typed)) { const el = document.getElementById(id); if (el && main.contains(el)) el.value = value; }
  renderedView = v;
  updateDot();
}
function metaLine(t) {
  const bits = [IMPORTANCE[t.importance] || 'matters'];
  if (t.size === 'ongoing') bits.push('ongoing');
  else {
    if (t.due) bits.push(endOfDay(t.due) < Date.now() ? `was due ${relDay(t.due)}` : `due ${relDay(t.due)}`);
    if (t.milestone && (!t.due || t.milestone < t.due)) bits.push(`aiming for ${relDay(t.milestone)}`);
    if (t.size !== 'hours') bits.push(SIZES[t.size]);
  }
  return bits.join(' · ');
}
function chips(name, options, current) {
  return options.map(([v, label]) => `<button class="chip ${String(current) === String(v) ? 'on' : ''}" data-act="${name}" data-v="${v}">${esc(label)}</button>`).join('');
}

function viewNow() {
  const now = Date.now();
  const t = currentPick();
  let html = `<form class="quickadd" id="qa" autocomplete="off">
      <input id="qaText" placeholder="Add a task, press Enter" enterkeyhint="done">
      <button type="button" data-act="addDetailed" aria-label="Add with details">+</button></form>`;
  const stale = staleTasks();
  if (stale.length && now - lastSweep() > 7 * DAY) {
    html += `<div class="banner"><span>Fresh start: ${stale.length} ${stale.length === 1 ? 'thing has' : 'things have'} gone stale.</span><button class="chip" data-act="sweep">Sweep</button></div>`;
  }
  if (!t) {
    const later = Object.values(S.tasks).filter(x => x.status === 'active' && x.snoozeUntil > now).sort((a, b) => a.snoozeUntil - b.snoozeUntil);
    html += later.length
      ? `<div class="card empty">Everything's planned for later. Next up ${relTime(later[0].snoozeUntil)}: <i>${esc(later[0].text)}</i>.</div>`
      : `<div class="card empty">Nothing on the list. Suspicious.</div>`;
    main.innerHTML = html; bindQuickAdd(); return;
  }
  const b = breakdown(t, now);
  html += `<article class="card">
    <div class="meta">${esc(metaLine(t))}${b.cool < 1 ? ' · cooling off' : ''}</div>
    <h2 class="task-text" data-act="edit" data-id="${t.id}">${esc(t.text)}</h2>
    <div class="line"><b>First move</b>${t.firstStep ? esc(t.firstStep) + ` <button class="linkish" data-act="firstMove">change</button>` : `<button class="linkish" data-act="firstMove">name the first tiny step</button>`}</div>
    ${t.bundle ? `<div class="line"><b>With</b>${esc(t.bundle)}</div>` : ''}
    ${t.plan ? `<div class="line"><b>You said</b>${esc(t.plan)}</div>` : ''}
    <div class="row"><span class="label">Going in, it feels</span>${chips('feel', FEELS, S.ui.feel)}</div>
    <div class="row"><span class="label">Just for</span>${chips('slice', SLICES.map(m => [m, m + ' min']), S.ui.slice)}</div>
    <button class="btn primary" data-act="start">Start</button>
    <div class="quiet">
      <button class="linkish" data-act="skip">Not this one…</button>
      <button class="linkish" data-act="doneNow">${t.size === 'ongoing' ? 'Did it today' : 'Done already'}</button>
      <button class="linkish" data-act="why">Why this one?</button>
    </div></article>`;
  main.innerHTML = html; bindQuickAdd();
}
function bindQuickAdd() {
  const f = $('#qa'); if (!f) return;
  f.addEventListener('submit', e => {
    e.preventDefault();
    const v = $('#qaText').value.trim(); if (!v) return;
    newTask(v); $('#qaText').value = '';
    if (!S.ui.pick) repick();
    toast('Added.'); commit();
  });
}

function viewRun() {
  const t = S.tasks[session.taskId];
  main.innerHTML = `<div class="card run">
    <div class="meta">${esc(session.theme)} · ${session.sliceMin}-minute slice</div>
    <div class="timer" id="timer">--:--</div>
    <div class="bar"><i id="bar"></i></div>
    <h2 class="task-text center">${esc(t ? t.text : '(deleted task)')}</h2>
    ${t && t.firstStep ? `<div class="line center"><b>First move</b>${esc(t.firstStep)}</div>` : ''}
    ${t && t.bundle ? `<div class="line center"><b>With</b>${esc(t.bundle)}</div>` : ''}
    <div class="btns"><button class="btn" data-act="runDone">${t && t.size === 'ongoing' ? 'Done for today' : 'Done ✓'}</button><button class="btn" data-act="runStop">Stop</button></div>
  </div>`;
  const tick = () => {
    if (!session) return;
    const left = session.start + session.sliceMin * MIN - Date.now();
    if (left <= 0) { endSlice('timer'); return; }
    const s = Math.ceil(left / 1000);
    const txt = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
    const el = $('#timer'); if (el) el.textContent = txt;
    const bar = $('#bar'); if (bar) bar.style.width = (100 * (1 - left / (session.sliceMin * MIN))) + '%';
    document.title = `${txt} · Зараз`;
  };
  if (session.theme === 'noir' && renderedView !== 'run') typeOut(main.querySelector('.task-text'));
  tick(); tickTimer = setInterval(tick, 1000);
}

function feelComparison(before, after) {
  if (!before || !after) return '';
  const d = before - after;
  if (d > 0) return `Went in expecting <i>${FEEL_WORD[before]}</i>, came out <i>${FEEL_WORD[after]}</i>. The forecast was gloomier than the weather.`;
  if (d === 0) return `About what you expected.`;
  return `Worse than expected. Noted. That's data, not a verdict.`;
}
function viewDebrief() {
  const d = S.ui.debrief, t = S.tasks[d.taskId];
  const s = STICKERS.find(x => x.id === d.sticker);
  const head = d.kind === 'done'
    ? (t && t.size === 'ongoing' ? 'Done for today.' : 'Done. Into the graveyard it goes.')
    : pickOne(["Time. That's a slice.", 'Slice done.', 'Ding.']);
  main.innerHTML = `<div class="card">
    <h2 class="h center">${head}</h2>
    ${s ? `<div class="reveal">${stickerImg(s)}<div><span style="font-family:var(--font-task);font-size:1.2rem">${esc(s.uk)}</span> · ${esc(s.name)}${d.isNew ? '<span class="badge-new">new</span>' : ''}</div>
      <div class="meta">${s.rarity}${s.rarity === 'rare' ? ' ✨' : ''}</div></div>` : ''}
    <div class="row" style="justify-content:center"><span class="label">How was it, actually?</span>${chips('feelAfter', FEELS, d.feelAfter)}</div>
    <p class="center" id="cmp">${feelComparison(Number(d.feelBefore), Number(d.feelAfter))}</p>
    ${d.kind === 'timer' && t && t.status === 'active'
      ? `<button class="btn primary" data-act="keepGoing">Keep going · 25 min</button>
         <div class="btns"><button class="btn" data-act="debDone">${t.size === 'ongoing' ? 'Done for today' : 'Done with it ✓'}</button><button class="btn" data-act="swap">Swap tasks</button></div>
         <div class="btns one"><button class="btn" data-act="leave">Stop for now</button></div>`
      : `<div class="btns"><button class="btn" data-act="swap">Next task</button><button class="btn" data-act="leave">Stop for now</button></div>`}
  </div>`;
}

function viewQueue() {
  const now = Date.now();
  const list = ranked(now);
  const later = Object.values(S.tasks).filter(t => t.status === 'active' && t.snoozeUntil > now).sort((a, b) => a.snoozeUntil - b.snoozeUntil);
  main.innerHTML = `<div class="card">
    <div class="row" style="justify-content:space-between;margin-top:0"><h2 class="h" style="margin:0">Queue</h2>
      <span><button class="chip" data-act="addDetailed">+ New</button> <button class="chip" data-act="sweep">Sweep</button></span></div>
    <p class="meta">Ordered by score. Tap a task to edit it, or ▶ to do it now.</p>
    ${list.length ? `<ul class="list">${list.map(({ t, b }) => `<li>
        <div class="grow" data-act="edit" data-id="${t.id}"><div class="t">${esc(t.text)}</div><div class="s">${esc(metaLine(t))}${b.cool < 1 ? ' · cooling off' : ''}</div></div>
        <span class="score">${r1(b.score)}</span><button class="chip" data-act="doThis" data-id="${t.id}" aria-label="Do this now">▶</button></li>`).join('')}</ul>`
      : '<p class="empty">Empty.</p>'}
    ${later.length ? `<h3 class="h">Later</h3><ul class="list">${later.map(t => `<li>
        <div class="grow" data-act="edit" data-id="${t.id}"><div class="t">${esc(t.text)}</div><div class="s">${relTime(t.snoozeUntil)}${t.plan ? ' · ' + esc(t.plan) : ''}</div></div>
        <button class="chip" data-act="wake" data-id="${t.id}">now</button></li>`).join('')}</ul>` : ''}
  </div>`;
}

function feelStats() {
  const pairs = S.log.filter(e => e.type === 'feel' && Number(e.feelBefore) && Number(e.feelAfter));
  if (!pairs.length) return null;
  const before = pairs.reduce((s, e) => s + Number(e.feelBefore), 0) / pairs.length;
  const after = pairs.reduce((s, e) => s + Number(e.feelAfter), 0) / pairs.length;
  return { n: pairs.length, before, after, diff: before - after };
}
function viewStickers() {
  const counts = stickerCounts();
  const have = STICKERS.filter(s => counts[s.id]).length;
  const slices = S.log.filter(e => e.type === 'slice');
  const minutes = slices.reduce((s, e) => s + (Number(e.minutes) || 0), 0);
  const skips = S.log.filter(e => e.type === 'skip');
  const tally = {}; skips.forEach(e => { tally[e.reason || 'none'] = (tally[e.reason || 'none'] || 0) + 1; });
  const maxT = Math.max(1, ...Object.values(tally));
  const fs = feelStats();
  main.innerHTML = `<div class="card">
    <h2 class="h">Sticker book <span class="meta">${have} of ${STICKERS.length}</span></h2>
    <div class="stickers">${STICKERS.map(s => counts[s.id]
      ? `<div class="stk">${stickerImg(s)}${counts[s.id] > 1 ? `<span class="n">×${counts[s.id]}</span>` : ''}<div class="uk">${esc(s.uk)}</div><div>${esc(s.name)}</div></div>`
      : `<div class="stk locked"><img src="${stickerSrc(s)}" alt="not yet"><div class="uk">?</div><div>${s.rarity}</div></div>`).join('')}</div>
  </div>
  <div class="card">
    <h2 class="h">Ledger</h2>
    <table class="ledger">
      <tr><td>Slices</td><td>${slices.length}</td></tr>
      <tr><td>Minutes worked</td><td>${Math.round(minutes)}</td></tr>
      <tr><td>Tasks done</td><td>${S.log.filter(e => e.type === 'done').length}</td></tr>
      <tr><td>Starts</td><td>${S.log.filter(e => e.type === 'start').length}</td></tr>
    </table>
    ${fs ? `<h3 class="h">Forecast vs. weather</h3><p>Going in you averaged <b>${r1(fs.before)}</b>; coming out, <b>${r1(fs.after)}</b> (1 = fine, 4 = dread; ${fs.n} ${fs.n === 1 ? 'slice' : 'slices'}).</p>` : ''}
    ${skips.length ? `<h3 class="h">Why you skip</h3><table class="ledger">${Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, n]) => {
      const r = REASONS.find(x => x.id === k);
      return `<tr><td>${r ? r.title : 'just skipped'}</td><td><span class="hbar" style="width:${Math.round(90 * n / maxT)}px"></span> ${n}</td></tr>`;
    }).join('')}</table>` : ''}
  </div>`;
}

function viewGrave() {
  const dead = Object.values(S.tasks).filter(t => t.status === 'done' || t.status === 'buried').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  main.innerHTML = `<div class="card"><h2 class="h">Graveyard <span class="meta">цвинтар</span></h2>
    <p class="meta">Finished things, and things you decided not to do. Tap one to exhume it.</p>
    ${dead.length ? `<ul class="list">${dead.map(t => `<li data-act="graveItem" data-id="${t.id}"><span>${t.status === 'done' ? '✓' : '⚰'}</span>
      <div class="grow"><div class="t">${esc(t.text)}</div><div class="s">${t.status === 'done' ? 'done' : 'buried'} ${t.doneAt ? relDay(ymd(new Date(t.doneAt))) : ''}${t.minutes ? ` · ${Math.round(t.minutes)} min` : ''}</div></div></li>`).join('')}</ul>
      <div class="btns one"><button class="btn" data-act="clearGrave">Clear the graveyard</button></div>` : '<p class="empty">Nothing buried yet.</p>'}
  </div>`;
}

function viewSettings() {
  const st = S.settings;
  main.innerHTML = `<div class="card">
    <h2 class="h">Sync</h2>
    <p class="meta">${st.url ? (st.lastSync ? `Last synced ${relTime(st.lastSync)}.` : 'Not synced yet.') : 'Local only: data stays in this browser until you connect a Google Sheet (see README).'}
      ${S.dirty.length + S.pending.length ? ` ${S.dirty.length + S.pending.length} change(s) waiting.` : ''}</p>
    <p class="meta" id="syncErr" style="color:#c62828">${esc(lastSyncError)}</p>
    <form id="syncForm" autocomplete="off">
      <label class="meta" for="sUrl">Apps Script web app URL</label>
      <input class="field" id="sUrl" type="url" value="${esc(st.url)}" placeholder="https://script.google.com/macros/s/…/exec" style="width:100%;padding:10px;border-radius:8px;border:1px solid var(--line)">
      <label class="meta" for="sTok">Token</label>
      <input class="field" id="sTok" type="password" value="${esc(st.token)}" placeholder="from the setup() log" style="width:100%;padding:10px;border-radius:8px;border:1px solid var(--line)">
      <div class="btns"><button class="btn" type="submit">Save &amp; sync</button><button class="btn" type="button" data-act="syncNow">Sync now</button></div>
    </form>
  </div>
  <div class="card">
    <h2 class="h">Backups</h2>
    <div class="btns"><button class="btn" data-act="csvLog">Log as CSV</button><button class="btn" data-act="csvTasks">Tasks as CSV</button></div>
    <div class="btns"><button class="btn" data-act="backup">Download backup</button><button class="btn" data-act="restore">Restore backup</button></div>
    <input type="file" id="restoreFile" accept="application/json" hidden>
  </div>
  <div class="card">
    <h2 class="h">Odds and ends</h2>
    <div class="row"><span class="label">Chime</span>${chips('sound', [[1, 'on'], [0, 'off']], st.sound ? 1 : 0)}</div>
    <div class="row"><span class="label">Peek at a theme</span>${chips('peek', [['', 'paper'], ...THEMES.map(x => [x, x])], S.ui.peek || '')}</div>
    <p class="meta">Themes normally appear only while a slice is running: they're the reward for starting.</p>
  </div>`;
  $('#syncForm').addEventListener('submit', e => {
    e.preventDefault();
    S.settings.url = $('#sUrl').value.trim(); S.settings.token = $('#sTok').value.trim();
    S.settings.logCount = 0; // pull the whole log from the new backend
    save(); sync(true);
  });
  $('#restoreFile').addEventListener('change', restoreBackup);
}

/* ── Sheets (drawers) ──────────────────────────────────────── */
let sheetActs = {};
function openSheet(html, acts) {
  sheetActs = acts || {};
  $('#sheet').innerHTML = html;
  $('#scrim').classList.add('open'); $('#sheet').classList.add('open');
  const first = $('#sheet').querySelector('input[type=text],textarea');
  if (first && !('ontouchstart' in window)) setTimeout(() => first.focus(), 260);
}
function closeSheet() { $('#scrim').classList.remove('open'); $('#sheet').classList.remove('open'); sheetActs = {}; }
$('#scrim').addEventListener('click', closeSheet);
const val = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
const reasonBtns = () => REASONS.map(r => `<button class="reason" data-act="reason" data-v="${r.id}"><b>${r.title}</b><span>${r.sub}</span></button>`).join('');

function skipSheet(t) {
  openSheet(`<h2>What's the feeling?</h2><p class="sub">Name it, and we'll deal with that instead of the list.</p>
    <div class="reasons">${reasonBtns()}</div>
    <div class="quiet"><button class="linkish" data-act="justSkip">Just skip it</button><button class="linkish" data-act="close">Never mind</button></div>`, {
    close: closeSheet,
    justSkip: () => { logEvent('skip', t, { reason: 'none' }); updateTask(t, { skips: (t.skips || 0) + 1 }); cooldown(t); closeSheet(); commit(); },
    reason: el => {
      const r = el.dataset.v;
      logEvent('skip', t, { reason: r }); updateTask(t, { skips: (t.skips || 0) + 1 }); save();
      ({ lost: shrinkSheet, big: shrinkSheet, bored: boredSheet, dread: dreadSheet, far: farSheet, context: contextSheet, pulled: pulledSheet })[r](t, r);
    }
  });
}
function notNow(t, msg) { cooldown(t); closeSheet(); toast(msg || 'Back in the pile for a few hours.'); commit(); }
function shrinkSheet(t, why) {
  const sub = why === 'big'
    ? "Don't plan the whole thing. What's one piece you could finish, or the very first move?"
    : "What's the very first physical move? Small enough to do in two minutes.";
  openSheet(`<h2>Make it smaller.</h2><p class="sub">${sub}</p>
    <input type="text" id="fs" value="${esc(t.firstStep)}" placeholder="open the doc and type the title">
    <div class="btns"><button class="btn primary" data-act="go">Save · try 2 minutes</button><button class="btn" data-act="later">Save, not now</button></div>`, {
    go: () => { updateTask(t, { firstStep: val('fs') }); S.ui.pick = t.id; S.ui.slice = 2; closeSheet(); commit(); },
    later: () => { updateTask(t, { firstStep: val('fs') }); notNow(t); }
  });
}
function boredSheet(t) {
  const used = [...new Set(Object.values(S.tasks).map(x => x.bundle).filter(Boolean))];
  const opts = [...new Set([...used, ...BUNDLES])].slice(0, 8);
  openSheet(`<h2>Boring goes down easier with company.</h2><p class="sub">Pair it with something you like, and only let yourself have that thing while you do this.</p>
    <div class="row">${opts.map(o => `<button class="chip" data-act="pick" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>
    <input type="text" id="bd" value="${esc(t.bundle)}" placeholder="or something else">
    <div class="btns"><button class="btn primary" data-act="go">Pair it · back to it</button><button class="btn" data-act="later">Not now</button></div>`, {
    pick: el => { $('#bd').value = el.dataset.v; },
    go: () => { updateTask(t, { bundle: val('bd') }); S.ui.pick = t.id; closeSheet(); commit(); },
    later: () => { if (val('bd')) updateTask(t, { bundle: val('bd') }); notNow(t); }
  });
}
function dreadSheet(t) {
  const fs = feelStats();
  const evidence = fs && fs.n >= 3 && fs.diff > 0.2
    ? `<p class="sub">Your own numbers: slices feel about <b>${r1(fs.diff)}</b> points better than you expect going in (${fs.n} slices).</p>` : '';
  openSheet(`<h2>Dread, then.</h2><p class="kind">${pickOne(KIND)}</p>${evidence}
    <label for="dn">What's the dread about? (optional, just to name it)</label>
    <textarea id="dn" placeholder="they'll be annoyed it's late"></textarea>
    <div class="btns"><button class="btn primary" data-act="go">Two bad minutes</button><button class="btn" data-act="later">Not today</button></div>`, {
    go: () => { if (val('dn')) logEvent('note', t, { reason: 'dread', note: val('dn') }); S.ui.pick = t.id; S.ui.slice = 2; S.ui.feel = 4; closeSheet(); commit(); },
    later: () => { if (val('dn')) logEvent('note', t, { reason: 'dread', note: val('dn') }); notNow(t, 'Okay. It will be here.'); }
  });
}
function farSheet(t) {
  const opts = [[addDays(1), 'tomorrow'], [nextDow(5), 'Friday'], [nextDow(1), 'next Monday'], [addDays(7), 'in a week']];
  openSheet(`<h2>Give it a nearer deadline.</h2><p class="sub">A fake one. The real date stays where it is; the queue just starts caring sooner.</p>
    <div class="row">${opts.map(([d, l]) => `<button class="chip" data-act="pick" data-v="${d}">${l}</button>`).join('')}</div>
    <input type="date" id="ms" value="${esc(t.milestone || addDays(2))}">
    <div class="btns one"><button class="btn primary" data-act="go">Set it</button></div>`, {
    pick: el => { $('#ms').value = el.dataset.v; },
    go: () => { const d = val('ms'); if (d) updateTask(t, { milestone: d }); notNow(t, d ? `Aiming for ${relDay(d)}. Back in the pile.` : undefined); }
  });
}
function contextSheet(t) {
  const now = new Date();
  const opts = [
    ['later', 'later today', Date.now() + 3 * HOUR],
    ['eve', 'this evening', now.getHours() < 17 ? at(0, 18) : Date.now() + 3 * HOUR],
    ['morn', 'tomorrow morning', at(1, 8)],
    ['aft', 'tomorrow after school', at(1, 16)],
    ['wknd', 'the weekend', (() => {
      const dow = now.getDay();
      if (dow === 6 && now.getHours() < 10) return at(0, 10);
      if (dow === 6) return at(1, 10);
      const d = new Date(endOfDay(nextDow(6))); d.setHours(10, 0, 0, 0); return d.getTime();
    })()]
  ];
  let chosen = null;
  openSheet(`<h2>When and where, then?</h2><p class="sub">Pick a moment. It'll come back then, with your plan attached.</p>
    <div class="row">${opts.map(o => `<button class="chip" data-act="pick" data-v="${o[0]}">${o[1]}</button>`).join('')}</div>
    <input type="datetime-local" id="when">
    <label for="where">Where, or after what?</label>
    <input type="text" id="where" placeholder="after lunch, at my desk">
    <div class="btns one"><button class="btn primary" data-act="go">Plan it</button></div>`, {
    pick: el => {
      chosen = opts.find(o => o[0] === el.dataset.v);
      document.querySelectorAll('#sheet .chip').forEach(c => c.classList.toggle('on', c === el));
      const d = new Date(chosen[2]); $('#when').value = `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    },
    go: () => {
      const w = val('when'); const ms = w ? new Date(w).getTime() : Date.now() + 3 * HOUR;
      const label = chosen && ms === chosen[2] ? chosen[1] : relTime(ms);
      const where = val('where');
      updateTask(t, { snoozeUntil: ms, plan: where ? `${label}, ${where}` : label, cooldownUntil: 0 });
      logEvent('plan', t, { note: where, reason: label });
      repick(t.id); closeSheet(); toast(`See you ${label}.`); commit();
    }
  });
}
function pulledSheet(t) {
  openSheet(`<h2>Park it so it stops tugging.</h2><p class="sub">Write down whatever's pulling at you. It'll be on the list, so you don't have to hold it in your head.</p>
    <input type="text" id="pk" placeholder="reply to that email">
    <div class="btns"><button class="btn primary" data-act="go">Park it · 2 min on this</button><button class="btn" data-act="later">Park it · not now</button></div>`, {
    go: () => { if (val('pk')) newTask(val('pk')); S.ui.pick = t.id; S.ui.slice = 2; closeSheet(); toast('Parked.'); commit(); },
    later: () => { if (val('pk')) newTask(val('pk')); notNow(t, 'Parked. Both of them.'); }
  });
}
function whySheet(t) {
  const b = breakdown(t);
  const lines = [
    `importance        ${b.I}   (${IMPORTANCE[b.I]})`,
    `waiting ${r1(b.waiting)} days   aging +${r2(b.aging)}`,
    b.due ? `due ${relDay(b.due)}, ${r1(Math.max(b.slack, 0))} days slack   pressure +${r2(b.pressure)}` : 'no deadline       pressure +0',
    b.cool < 1 ? 'skipped recently  × 0.25' : '',
    '',
    `score = ${b.I} × (1 + ${r2(b.aging)} + ${r2(b.pressure)})${b.cool < 1 ? ' × 0.25' : ''} = ${r2(b.score)}`
  ].filter((x, i) => x !== '' || i === 4).join('\n');
  const rank = ranked().findIndex(x => x.t.id === t.id) + 1;
  openSheet(`<h2>Why this one?</h2><p class="sub">It's #${rank} of ${ranked().length}. Anything within 80% of the top score gets shuffled, so near-ties take turns.</p>
    <div class="why">${esc(lines)}</div>
    <p class="sub" style="margin-top:12px">Deadlines multiply importance rather than adding to it, so a trivial task can't win just by being urgent. Aging means nothing gets ignored forever.</p>
    <div class="btns one"><button class="btn" data-act="close">Got it</button></div>`, { close: closeSheet });
}
function editSheet(t, presetText) {
  const isNew = !t;
  const d = t || { text: presetText || '', firstStep: '', importance: 2, size: 'hours', due: '', milestone: '', bundle: '', plan: '', notes: '' };
  let imp = d.importance, size = d.size;
  openSheet(`<h2>${isNew ? 'New task' : 'Edit'}</h2>
    <label for="eText">Task</label><input type="text" id="eText" value="${esc(d.text)}">
    <label for="eFirst">First move</label><input type="text" id="eFirst" value="${esc(d.firstStep)}" placeholder="the smallest physical step">
    <label>How much it matters</label><div class="row">${chips('imp', [[1, 'nice to do'], [2, 'matters'], [3, 'matters a lot']], imp)}</div>
    <label>Size</label><div class="row">${chips('size', Object.entries(SIZES), size)}</div>
    <label for="eDue">Due</label><input type="date" id="eDue" value="${esc(d.due)}">
    <label for="eMs">Aiming for (a fake nearer deadline)</label><input type="date" id="eMs" value="${esc(d.milestone)}">
    <label for="eBundle">Pair it with</label><input type="text" id="eBundle" value="${esc(d.bundle)}" placeholder="a podcast, a café…">
    <label for="eNotes">Notes</label><textarea id="eNotes">${esc(d.notes)}</textarea>
    <div class="btns${isNew ? ' one' : ''}"><button class="btn primary" data-act="save">Save</button>
    ${isNew ? '' : `<button class="btn" data-act="bury">Bury it</button>`}</div>
    ${isNew ? '' : `<div class="quiet"><button class="linkish" data-act="done">Mark done</button>${t.plan || t.snoozeUntil > Date.now() ? '<button class="linkish" data-act="clearPlan">Clear the plan</button>' : ''}</div>`}`, {
    imp: el => { imp = Number(el.dataset.v); document.querySelectorAll('#sheet [data-act=imp]').forEach(c => c.classList.toggle('on', c === el)); },
    size: el => { size = el.dataset.v; document.querySelectorAll('#sheet [data-act=size]').forEach(c => c.classList.toggle('on', c === el)); },
    save: () => {
      const text = val('eText'); if (!text) { toast('A task needs a name.'); return; }
      const patch = { text, firstStep: val('eFirst'), importance: imp, size, due: val('eDue'), milestone: val('eMs'), bundle: val('eBundle'), notes: val('eNotes') };
      if (isNew) { const n = newTask(text, patch); if (!S.ui.pick) { S.ui.pick = n.id; S.ui.pickedAt = Date.now(); } }
      else updateTask(t, patch);
      closeSheet(); commit();
    },
    bury: () => { updateTask(t, { status: 'buried', doneAt: Date.now() }); logEvent('bury', t); if (S.ui.pick === t.id) repick(); closeSheet(); toast('Buried. No eulogy required.'); commit(); },
    done: () => { closeSheet(); markDoneNow(t); },
    clearPlan: () => { updateTask(t, { plan: '', snoozeUntil: 0 }); closeSheet(); commit(); }
  });
}
function markDoneNow(t) {
  completeTask(t);
  const st = awardSticker(t, 'done');
  S.ui.debrief = { kind: 'done', taskId: t.id, sessionId: '', theme: '', feelBefore: '', feelAfter: null, sticker: st && st.id, isNew: st && st.isNew };
  S.ui.view = 'debrief';
  if (S.ui.pick === t.id) S.ui.pick = null;
  commit();
}

/* ── Sweep ─────────────────────────────────────────────────── */
function lastSweep() {
  const ts = S.log.filter(e => e.type === 'sweep').map(e => Date.parse(e.ts)).filter(Boolean);
  if (ts.length) return Math.max(...ts);
  const first = S.log.length ? Date.parse(S.log[0].ts) : Date.now();
  return first || Date.now();
}
function staleTasks() {
  const now = Date.now();
  return Object.values(S.tasks).filter(t => eligible(t, now) && (
    (now - (t.lastWorked || t.created)) / DAY >= 14 ||
    (effectiveDue(t) && endOfDay(effectiveDue(t)) < now - DAY)));
}
function sweepSheet() {
  const list = staleTasks();
  let i = 0;
  const step = () => {
    if (i >= list.length) {
      logEvent('sweep', null, { note: `${list.length} reviewed` });
      closeSheet(); toast(list.length ? 'Swept. Fresh week.' : 'Nothing stale. Swept anyway.'); commit(); return;
    }
    const t = list[i], b = breakdown(t);
    const why = effectiveDue(t) && endOfDay(effectiveDue(t)) < Date.now() ? `was due ${relDay(effectiveDue(t))}` : `untouched for ${Math.round(b.waiting)} days`;
    openSheet(`<p class="sub">${i + 1} of ${list.length}${i === 0 ? ' · Fresh start. Nothing in here is a moral failing; just decide what each one is now.' : ''}</p>
      <h2>${esc(t.text)}</h2><p class="sub">${why}</p>
      <label for="swFirst">Smaller first move (optional)</label><input type="text" id="swFirst" value="${esc(t.firstStep)}">
      <label for="swDue">New date (optional)</label><input type="date" id="swDue" value="${esc(t.due)}">
      <div class="btns"><button class="btn primary" data-act="keep">Keep</button><button class="btn" data-act="bury">Bury it</button></div>
      <div class="quiet"><button class="linkish" data-act="stop">Finish later</button></div>`, {
      keep: () => {
        const patch = { lastWorked: Date.now() - 7 * DAY };
        if (val('swFirst') !== (t.firstStep || '')) patch.firstStep = val('swFirst');
        if (val('swDue') !== (t.due || '')) { patch.due = val('swDue'); patch.milestone = ''; }
        updateTask(t, patch); logEvent('keep', t, { reason: 'sweep' }); i++; step();
      },
      bury: () => { updateTask(t, { status: 'buried', doneAt: Date.now() }); logEvent('bury', t, { reason: 'sweep' }); i++; step(); },
      stop: () => { closeSheet(); commit(); }
    });
  };
  step();
}

/* ── Actions ───────────────────────────────────────────────── */
const ACT = {
  feel: el => { const v = Number(el.dataset.v); S.ui.feel = S.ui.feel === v ? null : v; save(); render(); },
  slice: el => { S.ui.slice = Number(el.dataset.v); save(); render(); },
  start: () => { const t = shownTask(); if (t) startSlice(t, S.ui.slice || 5, S.ui.feel); },
  skip: () => { const t = shownTask(); if (t) skipSheet(t); },
  why: () => { const t = shownTask(); if (t) whySheet(t); },
  firstMove: () => {
    const t = shownTask(); if (!t) return;
    openSheet(`<h2>First move</h2><p class="sub">The smallest physical action that counts as starting.</p>
      <input type="text" id="fs" value="${esc(t.firstStep)}" placeholder="open the doc and type the title">
      <div class="btns one"><button class="btn primary" data-act="go">Save</button></div>`,
    { go: () => { updateTask(t, { firstStep: val('fs') }); closeSheet(); commit(); } });
  },
  doneNow: () => { const t = shownTask(); if (t) markDoneNow(t); },
  edit: el => { const t = S.tasks[el.dataset.id]; if (t) editSheet(t); },
  addDetailed: () => { const q = $('#qaText'); editSheet(null, q ? q.value : ''); if (q) q.value = ''; },
  runDone: () => endSlice('done'),
  runStop: () => endSlice('stop'),
  feelAfter: el => {
    const d = S.ui.debrief; if (!d) return;
    const v = Number(el.dataset.v); const t = S.tasks[d.taskId];
    d.feelAfter = v;
    logEvent('feel', t, { feelBefore: d.feelBefore || '', feelAfter: v, reason: d.kind });
    commit();
  },
  keepGoing: () => { const d = S.ui.debrief; const t = d && S.tasks[d.taskId]; if (t) startSlice(t, 25, d.feelAfter || d.feelBefore, true); },
  debDone: () => {
    const d = S.ui.debrief; const t = d && S.tasks[d.taskId]; if (!t) return;
    completeTask(t); const st = awardSticker(t, 'done');
    Object.assign(d, { kind: 'done', sticker: st && st.id, isNew: st && st.isNew });
    if (S.ui.pick === t.id) S.ui.pick = null;
    commit();
  },
  swap: () => { const d = S.ui.debrief; S.ui.debrief = null; S.ui.view = 'now'; repick(d && d.taskId); commit(); },
  leave: () => { S.ui.debrief = null; S.ui.view = 'now'; repick(); commit(); },
  doThis: el => { S.ui.pick = el.dataset.id; S.ui.pickedAt = Date.now(); S.ui.slice = 5; S.ui.feel = null; S.ui.view = 'now'; logEvent('override', S.tasks[el.dataset.id]); commit(); },
  wake: el => { const t = S.tasks[el.dataset.id]; updateTask(t, { snoozeUntil: 0 }); commit(); },
  sweep: () => sweepSheet(),
  graveItem: el => {
    const t = S.tasks[el.dataset.id];
    openSheet(`<h2>${esc(t.text)}</h2><p class="sub">${t.status === 'done' ? 'Done' : 'Buried'}${t.doneAt ? ' ' + relDay(ymd(new Date(t.doneAt))) : ''}.</p>
      <div class="btns"><button class="btn primary" data-act="exhume">Exhume</button><button class="btn" data-act="del">Delete forever</button></div>`, {
      exhume: () => { updateTask(t, { status: 'active', snoozeUntil: 0, doneAt: 0, lastWorked: Date.now() }); logEvent('exhume', t); closeSheet(); toast('Risen.'); commit(); },
      del: () => { updateTask(t, { status: 'deleted' }); logEvent('delete', t); closeSheet(); commit(); }
    });
  },
  clearGrave: () => openSheet(`<h2>Clear the graveyard?</h2><p class="sub">Finished and buried tasks get deleted for good. The log keeps its history.</p>
      <div class="btns"><button class="btn primary" data-act="yes">Clear it</button><button class="btn" data-act="no">Keep them</button></div>`, {
    yes: () => { Object.values(S.tasks).filter(t => t.status === 'done' || t.status === 'buried').forEach(t => updateTask(t, { status: 'deleted' })); closeSheet(); commit(); },
    no: closeSheet
  }),
  syncNow: () => sync(true),
  sound: el => { S.settings.sound = el.dataset.v === '1'; save(); render(); },
  peek: el => { S.ui.peek = el.dataset.v; save(); render(); },
  csvLog: () => download('zaraz-log.csv', toCSV(S.log, LOG_FIELDS)),
  csvTasks: () => download('zaraz-tasks.csv', toCSV(Object.values(S.tasks), TASK_FIELDS)),
  backup: () => download(`zaraz-backup-${ymd(new Date())}.json`, JSON.stringify({ tasks: S.tasks, log: S.log }, null, 1), 'application/json'),
  restore: () => $('#restoreFile').click()
};
document.addEventListener('click', e => {
  const nav = e.target.closest('nav button[data-view]');
  if (nav) {
    if (session) { toast('Finish or stop the slice first.'); return; }
    if (S.ui.view === 'debrief') S.ui.debrief = null;
    S.ui.view = nav.dataset.view;
    if (S.ui.view !== 'settings') S.ui.peek = '';
    save(); render(); window.scrollTo(0, 0); return;
  }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const inSheet = el.closest('#sheet');
  const fn = inSheet ? sheetActs[el.dataset.act] : ACT[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el, e); }
});

/* ── Export / restore ──────────────────────────────────────── */
function toCSV(rows, cols) {
  const q = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\n');
}
function download(name, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function restoreBackup(e) {
  const file = e.target.files[0]; if (!file) return;
  file.text().then(txt => {
    const data = JSON.parse(txt);
    let n = 0;
    for (const r of Object.values(data.tasks || {})) {
      const t = normTask(r), l = S.tasks[t.id];
      if (!l || t.updated > l.updated) { S.tasks[t.id] = t; markDirty(t.id); n++; }
    }
    const have = new Set(S.log.map(x => x.id));
    for (const r of data.log || []) if (!have.has(r.id)) { S.log.push(normEvent(r)); S.pending.push(r.id); }
    S.log.sort((a, b) => (a.ts < b.ts ? -1 : 1));
    toast(`Restored ${n} task(s).`); commit();
  }).catch(err => toast('That file did not work: ' + err.message));
}

/* ── Sync ──────────────────────────────────────────────────── */
function normTask(r) {
  const t = {};
  for (const k of TASK_FIELDS) t[k] = r[k] == null ? '' : r[k];
  for (const k of TASK_NUM) t[k] = Number(t[k]) || 0;
  for (const k of ['due', 'milestone']) { const m = String(t[k] || '').match(/^\d{4}-\d{2}-\d{2}/); t[k] = m ? m[0] : ''; }
  for (const k of ['id', 'text', 'firstStep', 'plan', 'bundle', 'notes']) t[k] = String(t[k]);
  t.importance = [1, 2, 3].includes(t.importance) ? t.importance : 2;
  t.size = SIZES[t.size] ? t.size : 'hours';
  t.status = ['active', 'done', 'buried', 'deleted'].includes(t.status) ? t.status : 'active';
  return t;
}
function normEvent(r) {
  const e = {};
  for (const k of LOG_FIELDS) e[k] = r[k] == null ? '' : String(r[k]);
  return e;
}
let syncTimer = null, syncing = false, syncAgain = false, lastSyncError = '';
function scheduleSync(delay = 1500) { clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(), delay); updateDot(); }
function updateDot() {
  const dot = $('#syncDot'); if (!dot) return;
  let cls = '', title = 'local only';
  if (S.settings.url) {
    if (syncing) { cls = 'syncing'; title = 'syncing'; }
    else if (lastSyncError) { cls = 'error'; title = 'sync error: ' + lastSyncError; }
    else if (S.dirty.length || S.pending.length) { cls = 'pending'; title = 'changes waiting to sync'; }
    else { cls = 'ok'; title = 'synced'; }
  }
  dot.className = 'sync-dot ' + cls; dot.title = title;
}
async function sync(loud) {
  const st = S.settings;
  if (!st.url || !st.token) { if (loud) toast('Add the web app URL and token first.'); updateDot(); return; }
  if (syncing) { syncAgain = true; return; }
  if (!navigator.onLine) { lastSyncError = 'offline'; updateDot(); return; }
  syncing = true; updateDot();
  const sendTasks = S.dirty.map(id => S.tasks[id]).filter(Boolean).map(t => ({ ...t }));
  const sentAt = Object.fromEntries(sendTasks.map(t => [t.id, t.updated]));
  const pendingSet = new Set(S.pending);
  const sendLog = S.log.filter(e => pendingSet.has(e.id));
  try {
    const res = await fetch(st.url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ token: st.token, op: 'sync', tasks: sendTasks, log: sendLog, since: st.logCount || 0 })
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'server said no');
    for (const r of data.tasks || []) {
      const t = normTask(r), l = S.tasks[t.id];
      if (!l || t.updated > l.updated) S.tasks[t.id] = t;
    }
    S.dirty = S.dirty.filter(id => !(id in sentAt) || (S.tasks[id] && S.tasks[id].updated > sentAt[id]));
    const have = new Set(S.log.map(e => e.id));
    let added = 0;
    for (const r of data.log || []) if (!have.has(String(r.id))) { S.log.push(normEvent(r)); added++; }
    if (added) S.log.sort((a, b) => (a.ts < b.ts ? -1 : 1));
    const sentIds = new Set(sendLog.map(e => e.id));
    S.pending = S.pending.filter(id => !sentIds.has(id));
    st.logCount = Number(data.logCount) || 0;
    st.lastSync = Date.now(); lastSyncError = '';
    save();
    if (loud) toast('Synced.');
    if (!session && S.ui.view !== 'debrief' && !$('#sheet').classList.contains('open')) render();
  } catch (err) {
    lastSyncError = err.message || String(err);
    if (loud) toast('Sync failed: ' + lastSyncError);
  } finally {
    syncing = false; updateDot();
    const e = $('#syncErr'); if (e) e.textContent = lastSyncError;
    if (syncAgain) { syncAgain = false; scheduleSync(500); }
  }
}

/* ── Toast, lifecycle ──────────────────────────────────────── */
let toastTimer = null;
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
function wakeUp() {
  if (session && session.start + session.sliceMin * MIN <= Date.now()) { endSlice('timer'); return; }
  if (session) holdWake(true);
  render(); sync();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') wakeUp(); });
window.addEventListener('online', () => { lastSyncError = ''; sync(); });
setInterval(() => { if (document.visibilityState === 'visible' && !syncing) sync(); }, 5 * MIN);

window.zaraz = { get state() { return S; }, breakdown, ranked, sync }; // for poking at in the console
if (session && session.start + session.sliceMin * MIN <= Date.now()) endSlice('timer');
else { render(); sync(); }
})();
