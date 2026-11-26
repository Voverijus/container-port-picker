'use strict';
const MAX_NAMES = 25, MAX_LEN = 20, MAX_INFO = 500;
const STORE_KEY = 'containerPortPicker.v1';
const $ = id => document.getElementById(id);

/* ===== Animation timings in seconds ===== */
const T = {
  // Intro: containers appear -> helicopter -> ship
  pop: 1.0, heliArrive: 1.6, attach: 0.7, lift: 1.0, fly: 3.2, lower: 1.4, release: 0.5, heliLeave: 1.6,
  // Each round: shuffle -> crane -> truck -> reveal
  shuffleSteps: 4, shuffleStep: 0.45,
  craneMove: 0.9, hookDown: 0.7, hookUp: 0.7, traverse: 1.2, hookDownTruck: 0.7,
  truckEnter: 1.4, truckExit: 0.9, truckDrive: 1.2, zoom: 0.5,
  // Details reveal: container opens -> manifest flies to the middle -> text is typed
  open: 0.7, flow: 1.2
};

const S = {
  phase: 'setup', run: 0, skip: false, speed: 1,
  mode: 'simple',                 // mode of the running game
  original: [], originalEntries: [], remaining: [], winners: [], info: {}
};
// D = the draft being edited on the setup screen
const D = { mode: 'simple', rows: [], infoMap: {}, modalIdx: -1 };
const ABORT = Symbol('abort');
Sound.gate = () => S.skip;

const SAMPLE = [
  ['Diana', 'Fierce goddess of Roman, also Wonder Woman, beautiful name, worth 500 points'],
  ['Mickey', 'Famous mouse, created by Walt Disney, more than 100 years old, worth 300 points'],
  ['Alice', 'Fell down the rabbit hole and met a very busy white rabbit.\nWorth 200 points'],
  ['Bob', 'The Builder. Can we fix it? Yes we can! Worth 150 points'],
  ['Charlie', 'Owns a famous chocolate factory. Golden ticket included. Worth 400 points'],
  ['Fiona', ''], ['George', ''], ['Hannah', ''], ['Ivan', ''], ['Julia', ''], ['Kevin', ''], ['Laura', '']
];

/* ===== Canvas ===== */
const canvas = $('scene'), ctx = canvas.getContext('2d');
const dpr = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = W * dpr; canvas.height = H * dpr;
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  updateConfetti(dt); updateSparks(dt);
  renderScene(ctx, now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ===== Tween helpers ===== */
const clamp01 = x => Math.max(0, Math.min(1, x));
const lerp = (a, b, p) => a + (b - a) * p;
const linear = p => p;
const easeInOut = p => p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
const easeOut = p => 1 - Math.pow(1 - p, 3);
const easeOutBack = p => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };

function tween(sec, fn, ease = easeInOut) {
  const run = S.run;
  return new Promise((resolve, reject) => {
    if (S.skip || sec <= 0) { fn(1); resolve(); return; }
    const t0 = performance.now(), dur = sec * 1000 / S.speed;
    const step = () => {
      if (run !== S.run) return reject(ABORT);
      const p = clamp01((performance.now() - t0) / dur);
      if (S.skip || p >= 1) { fn(1); return resolve(); }
      fn(ease(p));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
const bg = p => { p.catch(() => {}); return p; };

async function guarded(fn) {
  try { await fn(); }
  catch (e) { if (e !== ABORT) console.error(e); }
  finally { S.skip = false; }
}

/* ===== Draft model: names + details ===== */
const blankRow = () => ({ name: '', info: '' });
const blankRows = n => Array.from({ length: n }, blankRow);
const cleanRow = r => ({ name: String((r && r.name) || '').slice(0, MAX_LEN), info: String((r && r.info) || '').slice(0, MAX_INFO) });

// "Name - description" (first " - " with spaces around; en/em dashes also work)
function parseLine(line) {
  const m = line.match(/^(.*?)\s[-–—]\s([\s\S]*)$/);
  if (!m) return { name: line.trim(), info: '' };
  return { name: m[1].trim(), info: m[2].trim().slice(0, MAX_INFO) };
}

function collect() {
  const raw = D.mode === 'details'
    ? D.rows.map(r => ({ name: r.name, info: r.info }))
    : $('names').value.split(/\r?\n/).map(n => ({ name: n, info: '' }));
  const errors = [], warnings = [];
  let cut = 0;
  const entries = raw
    .map(e => ({ name: e.name.trim().replace(/\s+/g, ' '), info: (e.info || '').trim() }))
    .filter(e => e.name)
    .map(e => { if (e.name.length > MAX_LEN) { cut++; e.name = e.name.slice(0, MAX_LEN).trim(); } return e; });
  const names = entries.map(e => e.name);
  if (cut) warnings.push(`${cut} name(s) longer than ${MAX_LEN} characters will be shortened.`);
  if (names.length > MAX_NAMES) errors.push(`Too many names: ${names.length}. Maximum is ${MAX_NAMES}.`);
  const seen = new Set(), dups = new Set();
  names.forEach(n => { const k = n.toLowerCase(); if (seen.has(k)) dups.add(n); else seen.add(k); });
  if (dups.size) errors.push(`Duplicate names: ${[...dups].join(', ')}. Please make each name unique (e.g. "Anna K.").`);
  return { entries, names, errors, warnings };
}

function validate() {
  const r = collect();
  const counter = $('counter');
  const withInfo = r.entries.filter(e => e.info).length;
  counter.textContent = `${r.names.length}/${MAX_NAMES}` + (D.mode === 'details' ? ` · ${withInfo} with details` : '');
  counter.classList.toggle('over', r.names.length > MAX_NAMES);
  const box = $('messages'); box.innerHTML = '';
  const add = (cls, msg) => { const d = document.createElement('div'); d.className = cls; d.textContent = msg; box.appendChild(d); };
  r.errors.forEach(m => add('error', '⛔ ' + m));
  r.warnings.forEach(m => add('warn', '⚠️ ' + m));
  $('loadBtn').disabled = r.errors.length > 0 || r.names.length === 0;
  return r;
}

/* ===== Persistence (browser localStorage) ===== */
function saveDraft() {
  if (S.phase !== 'setup') return;
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ mode: D.mode, text: $('names').value, rows: D.rows, infoMap: D.infoMap })); } catch (e) {}
}
function loadDraft() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { return null; }
}

/* ===== Rows editor (details mode) ===== */
function focusRow(i) {
  const row = $('rows').children[i];
  if (row) row.querySelector('.nm').focus();
}
function renderRows() {
  const box = $('rows'); box.innerHTML = '';
  D.rows.forEach((r, i) => {
    const row = document.createElement('div'); row.className = 'nrow'; row.dataset.i = i;
    const num = document.createElement('span'); num.className = 'num'; num.textContent = i + 1;
    const inp = document.createElement('input');
    inp.className = 'nm'; inp.type = 'text'; inp.maxLength = MAX_LEN; inp.placeholder = 'Name';
    inp.spellcheck = false; inp.value = r.name; inp.readOnly = S.phase !== 'setup';
    const det = document.createElement('button');
    det.type = 'button'; det.className = 'det' + (r.info ? ' has' : ''); det.textContent = '📝';
    det.title = r.info ? 'Edit details' : 'Add details';
    const del = document.createElement('button');
    del.type = 'button'; del.className = 'del'; del.textContent = '✕'; del.title = 'Remove';
    row.append(num, inp, det, del);
    box.appendChild(row);
  });
  $('addRowBtn').disabled = D.rows.length >= MAX_NAMES;
}

$('rows').addEventListener('input', e => {
  const inp = e.target.closest('.nm'); if (!inp || S.phase !== 'setup') return;
  D.rows[+inp.closest('.nrow').dataset.i].name = inp.value;
  validate(); saveDraft();
});
$('rows').addEventListener('click', e => {
  if (S.phase !== 'setup') return;
  const row = e.target.closest('.nrow'); if (!row) return;
  const i = +row.dataset.i;
  if (e.target.closest('.det')) openModal(i);
  else if (e.target.closest('.del')) {
    D.rows.splice(i, 1);
    if (!D.rows.length) D.rows.push(blankRow());
    renderRows(); validate(); saveDraft();
  }
});
$('rows').addEventListener('keydown', e => {
  const inp = e.target.closest('.nm');
  if (!inp || e.key !== 'Enter' || S.phase !== 'setup') return;
  e.preventDefault();
  const i = +inp.closest('.nrow').dataset.i;
  if (i + 1 >= D.rows.length && D.rows.length < MAX_NAMES) { D.rows.push(blankRow()); renderRows(); }
  focusRow(i + 1);
});
$('rows').addEventListener('paste', e => {
  const inp = e.target.closest('.nm'); if (!inp || S.phase !== 'setup') return;
  const text = (e.clipboardData || window.clipboardData).getData('text');
  if (!/\n/.test(text) && !/\s[-–—]\s/.test(text)) return;       // normal single-name paste
  e.preventDefault();
  const i = +inp.closest('.nrow').dataset.i;
  const parsed = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(parseLine);
  const replaceCurrent = !D.rows[i].name.trim();
  D.rows.splice(replaceCurrent ? i : i + 1, replaceCurrent ? 1 : 0, ...parsed);
  if (D.rows.length > MAX_NAMES) D.rows.length = MAX_NAMES;
  renderRows(); validate(); saveDraft();
});
$('addRowBtn').addEventListener('click', () => {
  if (S.phase !== 'setup' || D.rows.length >= MAX_NAMES) return;
  D.rows.push(blankRow()); renderRows(); focusRow(D.rows.length - 1); saveDraft();
});

/* ===== Details modal ===== */
function updateMdCount() { $('mdCount').textContent = `${$('mdText').value.length}/${MAX_INFO}`; }
function openModal(i) {
  const r = D.rows[i]; if (!r) return;
  if (!r.name.trim()) { focusRow(i); return; }
  D.modalIdx = i;
  $('mdName').textContent = r.name.trim();
  $('mdText').value = r.info || '';
  updateMdCount();
  $('modal').classList.remove('hidden');
  $('mdText').focus();
}
function closeModal() { $('modal').classList.add('hidden'); D.modalIdx = -1; }
function saveModal() {
  const r = D.rows[D.modalIdx];
  if (r) r.info = $('mdText').value.trim().slice(0, MAX_INFO);
  closeModal(); renderRows(); validate(); saveDraft();
}
$('mdText').addEventListener('input', updateMdCount);
$('mdSave').addEventListener('click', saveModal);
$('mdCancel').addEventListener('click', closeModal);
$('modal').addEventListener('mousedown', e => { if (e.target === $('modal')) closeModal(); });

/* ===== Mode switch ===== */
function applyMode() {
  const det = D.mode === 'details';
  $('namesPanel').classList.toggle('details', det);
  $('modeSimple').classList.toggle('on', !det);
  $('modeDetails').classList.toggle('on', det);
  if (det) renderRows();
}
function setMode(m) {
  if (S.phase !== 'setup' || m === D.mode) return;
  if (m === 'details') {
    const names = $('names').value.split(/\r?\n/).map(n => n.trim()).filter(Boolean);
    D.rows = names.map(n => ({ name: n.slice(0, MAX_LEN), info: D.infoMap[n.toLowerCase()] || '' }));
    if (D.rows.length < MAX_NAMES) D.rows.push(blankRow());
  } else {
    D.rows.forEach(r => {                                   // remember details while hidden
      const k = r.name.trim().toLowerCase();
      if (!k) return;
      if (r.info) D.infoMap[k] = r.info; else delete D.infoMap[k];
    });
    $('names').value = D.rows.map(r => r.name.trim()).filter(Boolean).join('\n');
  }
  D.mode = m;
  applyMode(); validate(); saveDraft();
}
$('modeSimple').addEventListener('click', () => setMode('simple'));
$('modeDetails').addEventListener('click', () => setMode('details'));

/* ===== UI ===== */
function setStatus(txt) { const s = $('status'); s.textContent = txt; s.classList.toggle('hidden', !txt); }
function hideBanner() { $('banner').classList.add('hidden'); }
function showBanner(num, name, isLast) {
  $('bannerLabel').textContent = isLast ? `🏆 WINNER #${num} – the last one!` : `🏆 WINNER #${num}`;
  $('bannerName').textContent = name;
  const b = $('banner'); b.classList.remove('hidden');
  b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
}
function hasInfo(name) { return S.mode === 'details' && !!S.info[name]; }
function renderWinners() {
  const ol = $('winnerList'); ol.innerHTML = '';
  S.winners.forEach(n => {
    const li = document.createElement('li'); li.textContent = n;
    if (hasInfo(n)) { li.className = 'has-info'; li.dataset.name = n; li.title = 'Show details'; }
    ol.appendChild(li);
  });
  $('noWinners').classList.toggle('hidden', S.winners.length > 0);
}
function showRemaining() {
  if (S.mode === 'details') { D.rows = S.remaining.map(n => ({ name: n, info: S.info[n] || '' })); renderRows(); }
  else $('names').value = S.remaining.join('\n');
}
function setPhase(p) { S.phase = p; updateUI(); }
function updateUI() {
  const ph = S.phase, animating = ph === 'intro' || ph === 'picking';
  $('names').readOnly = ph !== 'setup';
  document.querySelectorAll('.nm').forEach(i => { i.readOnly = ph !== 'setup'; });
  $('modeSimple').disabled = $('modeDetails').disabled = ph !== 'setup';
  $('loadBtn').classList.toggle('hidden', ph !== 'setup');
  const pick = $('pickBtn');
  pick.disabled = !(ph === 'ready' || ph === 'revealed');
  pick.textContent = ph === 'intro' ? '⏳ Loading…' : ph === 'picking' ? '⏳ Picking…'
    : ph === 'done' ? '🎉 All picked' : S.winners.length ? '🎲 Pick next winner' : '🎲 Pick a winner';
  $('skipBtn').disabled = !animating;
  $('restartBtn').disabled = ph === 'setup';
  $('namesPanel').classList.toggle('collapsed', ph !== 'setup');
  $('namesPanel').classList.toggle('setup', ph === 'setup');
  $('namesSummary').textContent = ph === 'setup' ? '' : `${S.remaining.length} left`;
  if (ph === 'setup') validate();
  else { $('counter').textContent = `Remaining: ${S.remaining.length}`; $('counter').classList.remove('over'); $('messages').innerHTML = ''; }
}

/* ===== Manifest (winner details) ===== */
const mf = $('manifest');
function setMfProgress(text, n) { $('mfShown').textContent = text.slice(0, n); $('mfRest').textContent = text.slice(n); }
function fitManifest() {
  const body = $('mfBody'), fw = $('stage').clientWidth;
  let fs = Math.round(fw * 0.026); const min = Math.round(fw * 0.011);
  body.style.fontSize = fs + 'px';
  while (fs > min && body.scrollHeight > body.clientHeight + 1) { fs -= 1; body.style.fontSize = fs + 'px'; }
}
function hideInfo() { mf.classList.remove('show', 'flying'); mf.style.opacity = ''; mf.style.transform = ''; }
window.addEventListener('resize', () => { if (mf.classList.contains('show')) fitManifest(); });

function showPopup(name) {
  const t = S.info[name]; if (!t) return;
  $('popName').textContent = name; $('popText').textContent = t;
  $('infoPop').classList.remove('hidden');
}
function closePopup() { $('infoPop').classList.add('hidden'); }
$('popClose').addEventListener('click', closePopup);
$('winnerList').addEventListener('click', e => {
  const li = e.target.closest('li');
  if (li && li.dataset.name) showPopup(li.dataset.name);
});
document.addEventListener('keydown', e => {
  const modalOpen = !$('modal').classList.contains('hidden');
  if (e.key === 'Escape') { if (modalOpen) closeModal(); else closePopup(); }
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && modalOpen) saveModal();
});

/* ===== Scene reset ===== */
function resetScene() {
  S.run++; S.skip = false;
  Sound.stopAll();
  resetWorld();
  hideBanner(); hideInfo(); closePopup(); setStatus('');
}

/* ===== Intro: containers -> helicopter -> ship ===== */
async function runIntro() {
  const w = world, g = w.group, h = w.heli, n = w.items.length;
  g.visible = true;
  setStatus('📦 Preparing containers…');
  await tween(T.pop, p => w.items.forEach((it, i) => { it.pop = easeOutBack(clamp01(p * 2 - i / n)); }), linear);

  setStatus('🚁 Helicopter is on its way…');
  Sound.startLoop('rotor');
  h.visible = true; h.attached = false; h.L = 150; h.x = -220; h.y = 110;
  const hx = g.x, hy = heliYFor(150);
  await tween(T.heliArrive, p => { h.x = lerp(-220, hx, p); h.y = lerp(110, hy, p); });
  h.attached = true;
  await tween(T.attach, p => { h.L = lerp(150, 70, p); });
  Sound.clank();

  g.layer = 'air';
  setStatus('🚁 Lifting the containers…');
  const y0 = g.y;
  await tween(T.lift, p => { g.y = lerp(y0, y0 - 120, p); });

  setStatus('🚢 Flying to the ship…');
  const x0 = g.x, s0 = g.s, y1 = g.y, yAbove = DECK_Y - PH - 70;
  await tween(T.fly, p => { g.x = lerp(x0, SHIP_GX, p); g.s = lerp(s0, 1, p); g.y = lerp(y1, yAbove, p) - Math.sin(p * Math.PI) * 25; });

  setStatus('⬇️ Lowering onto the ship…');
  await tween(T.lower, p => { g.y = lerp(yAbove, DECK_Y - PH, p); g.bobAmt = p; });
  Sound.thud();
  g.layer = 'ground'; h.attached = false;
  const hx1 = h.x, hy1 = h.y;
  bg(tween(T.heliLeave, p => { h.x = lerp(hx1, W + 260, p); h.y = lerp(hy1, 50, p); })
    .then(() => { h.visible = false; Sound.stopLoop('rotor'); }));
  await tween(T.release, p => { g.frame = 1 - p; });
  g.frame = 0;
}

/* ===== One round ===== */
function moveItems(perm, sec) {
  const items = world.items;
  items.forEach((it, i) => {
    const p = slotPos(perm[i]);
    it.sx = it.lx; it.sy = it.ly; it.tx = p.x; it.ty = p.y; it.hop = 25 + Math.random() * 70; it.slot = perm[i];
  });
  return tween(sec, p => items.forEach(it => {
    it.lx = lerp(it.sx, it.tx, p);
    it.ly = lerp(it.sy, it.ty, p) - Math.sin(p * Math.PI) * it.hop;
  }));
}

/* Container opens, manifest flies out to the middle, text is typed */
async function revealInfo(win, text) {
  const tr = world.truck, k = $('stage').clientWidth / W;
  setStatus('📦 Opening the container…');
  Sound.clank();
  await tween(T.open, p => { tr.open = p; }, easeOut);

  $('mfName').textContent = win.name;
  setMfProgress(text, 0);
  fitManifest();
  const ex = mf.offsetLeft + mf.offsetWidth / 2, ey = mf.offsetTop + mf.offsetHeight / 2;
  const topY = TRUCK_BED_Y - (tr.cScale - 1) * 18 - CH * tr.cScale;
  const sx = TRUCK_ANNOUNCE_X * k, sy = topY * k;
  mf.style.opacity = '0';
  mf.style.transform = `translate(${sx - ex}px, ${sy - ey}px) scale(0.05)`;
  mf.classList.add('show', 'flying');
  setStatus('📋 Unpacking the manifest…');
  Sound.tone(250, 0.9, { vol: 0.12, slideTo: 1100 });
  const letters = text.replace(/\s/g, '') || '*';
  await tween(T.flow, p => {
    mf.style.opacity = String(Math.min(1, p * 2.5));
    mf.style.transform = `translate(${(sx - ex) * (1 - p)}px, ${(sy - ey) * (1 - p)}px) scale(${lerp(0.05, 1, p)}) rotate(${(1 - p) * -8}deg)`;
    if (p < 1) for (let i = 0; i < 2; i++) spawnSpark(TRUCK_ANNOUNCE_X, topY - 8, ex / k, ey / k, letters[randInt(letters.length)]);
  }, easeInOut);
  mf.classList.remove('flying'); mf.style.opacity = ''; mf.style.transform = '';

  setStatus('');
  const len = text.length; let lastTick = 0;
  await tween(Math.min(3.5, 0.8 + len / 160), p => {
    const n = Math.round(p * len);
    if (n - lastTick >= 4) { lastTick = n; Sound.tone(700 + Math.random() * 300, 0.03, { type: 'square', vol: 0.03 }); }
    setMfProgress(text, n);
  }, linear);
}

async function runRound() {
  const w = world, cr = w.crane, tr = w.truck;
  hideBanner(); hideInfo(); closePopup();
  if (tr.open > 0) { const o0 = tr.open; bg(tween(0.3, p => { tr.open = o0 * (1 - p); })); }
  const items = w.items, n = items.length;
  const idx = randInt(n), win = items[idx];            // <- the random pick

  const truckTask = bg((async () => {
    if (tr.item) {
      Sound.startLoop('truck');
      const x0 = tr.x;
      await tween(T.truckExit, p => { tr.x = lerp(x0, TRUCK_OFF_X, p); });
      tr.item = null; tr.cScale = 1; tr.glow = false; tr.open = 0;
      Sound.stopLoop('truck');
    }
    tr.x = TRUCK_OFF_X;
    Sound.startLoop('truck');
    await tween(T.truckEnter, p => { tr.x = lerp(TRUCK_OFF_X, TRUCK_LOAD_X, p); }, easeOut);
    Sound.stopLoop('truck');
  })());

  setStatus('🔀 Shuffling containers on the ship…');
  for (let k = 0; k < T.shuffleSteps; k++) {
    const perm = shuffled([...Array(n).keys()]);
    if (k === T.shuffleSteps - 1) {
      const c = perm[idx] % w.cols; let top = c;
      for (let i = c; i < n; i += w.cols) top = i;
      if (perm[idx] !== top) { const j = perm.indexOf(top); [perm[idx], perm[j]] = [perm[j], perm[idx]]; }
    }
    await moveItems(perm, T.shuffleStep);
    Sound.thud();
  }

  setStatus('🏗️ Crane is picking a container…');
  Sound.startLoop('crane');
  const wp = () => itemWorld(win);
  const tx0 = cr.tx;
  await tween(T.craneMove, p => { cr.tx = lerp(tx0, wp().x, p); });
  const h0 = cr.hook;
  await tween(T.hookDown, p => { cr.hook = lerp(h0, wp().bottom - CH - 6, p); });
  items.splice(idx, 1); w.carried = win; Sound.clank();
  const LIFT = 185, h1 = cr.hook;
  await tween(T.hookUp, p => { cr.hook = lerp(h1, LIFT, p); });
  const tx1 = cr.tx;
  await tween(T.traverse, p => { cr.tx = lerp(tx1, TRUCK_LOAD_X, p); });
  await truckTask;
  setStatus('🚚 Loading onto the truck…');
  const bedHook = TRUCK_BED_Y - CH - 6;
  await tween(T.hookDownTruck, p => { cr.hook = lerp(LIFT, bedHook, p); });
  w.carried = null; tr.item = win; tr.cScale = 1; tr.glow = false; tr.open = 0;
  Sound.clank(); Sound.stopLoop('crane');
  const hk = cr.hook;
  bg(tween(T.hookUp, p => { cr.hook = lerp(hk, BEAM_Y + 45, p); }));

  setStatus('🚚 Heading to the winner zone…');
  Sound.startLoop('truck');
  await tween(T.truckDrive, p => { tr.x = lerp(TRUCK_LOAD_X, TRUCK_ANNOUNCE_X, p); });
  Sound.stopLoop('truck'); Sound.horn();
  tr.glow = true;
  await tween(T.zoom, p => { tr.cScale = lerp(1, 2.2, p); }, easeOutBack);

  // Reveal the name
  S.winners.push(win.name);
  S.remaining = world.items.map(i => i.name);
  renderWinners();
  showRemaining();
  showBanner(S.winners.length, win.name, S.remaining.length === 0);
  spawnConfetti(); Sound.fanfare(); setStatus('');

  // Reveal the details (only in "With details" mode and only if this name has text)
  const text = hasInfo(win.name) ? S.info[win.name] : '';
  if (text) { await revealInfo(win, text); setStatus(''); }

  setPhase(S.remaining.length ? 'revealed' : 'done');
}

/* ===== Event handlers ===== */
$('names').addEventListener('input', () => { if (S.phase === 'setup') { validate(); saveDraft(); } });

$('sampleBtn').addEventListener('click', () => {
  if (S.phase !== 'setup') return;
  if (D.mode === 'details') { D.rows = SAMPLE.map(([name, info]) => ({ name, info })); renderRows(); }
  else $('names').value = SAMPLE.map(s => s[0]).join('\n');
  validate(); saveDraft();
});

$('loadBtn').addEventListener('click', () => {
  const r = validate();
  if (r.errors.length || !r.names.length) return;
  Sound.init();
  S.mode = D.mode;
  S.originalEntries = r.entries.map(e => ({ ...e }));
  S.original = [...r.names]; S.remaining = [...r.names]; S.winners = [];
  S.info = {};
  if (S.mode === 'details') r.entries.forEach(e => { if (e.info) S.info[e.name] = e.info; });
  renderWinners();
  if (S.mode === 'details') { D.rows = r.entries.map(e => ({ ...e })); renderRows(); }
  else $('names').value = r.names.join('\n');
  saveDraft();                                   // save the draft while still in setup phase
  resetScene();
  makeItems(r.names);
  setPhase('intro');
  guarded(async () => { await runIntro(); setStatus('✅ Ship loaded – press “Pick a winner”'); setPhase('ready'); });
});

$('pickBtn').addEventListener('click', () => {
  if (S.phase !== 'ready' && S.phase !== 'revealed') return;
  Sound.init();
  setPhase('picking');
  guarded(runRound);
});

$('skipBtn').addEventListener('click', () => { if (S.phase === 'intro' || S.phase === 'picking') S.skip = true; });

$('restartBtn').addEventListener('click', () => {
  if (!S.original.length) return;
  resetScene();
  S.winners = []; S.remaining = [...S.original];
  renderWinners();
  D.mode = S.mode;
  if (S.mode === 'details') D.rows = S.originalEntries.map(e => ({ ...e }));
  else $('names').value = S.original.join('\n');
  applyMode();
  setPhase('setup');
});

$('clearBtn').addEventListener('click', () => {
  resetScene();
  S.original = []; S.originalEntries = []; S.remaining = []; S.winners = []; S.info = {};
  $('names').value = '';
  D.rows = blankRows(3); D.infoMap = {};
  try { localStorage.removeItem(STORE_KEY); } catch (e) {}
  renderWinners();
  applyMode();
  setPhase('setup');
});

$('soundBtn').addEventListener('click', () => {
  Sound.init();
  Sound.setMuted(!Sound.muted);
  $('soundBtn').textContent = Sound.muted ? '🔇 Off' : '🔊 On';
});
$('namesToggle').addEventListener('click', () => $('namesPanel').classList.toggle('collapsed'));
$('speed').addEventListener('change', e => { S.speed = parseFloat(e.target.value) || 1; });

/* ===== Init ===== */
(function init() {
  const d = loadDraft();
  if (d) {
    D.mode = d.mode === 'details' ? 'details' : 'simple';
    D.rows = Array.isArray(d.rows) && d.rows.length ? d.rows.slice(0, MAX_NAMES).map(cleanRow) : blankRows(3);
    D.infoMap = (d.infoMap && typeof d.infoMap === 'object') ? d.infoMap : {};
    $('names').value = String(d.text || '');
  } else {
    D.rows = blankRows(3);
  }
  applyMode();
  renderWinners();
  updateUI();
})();