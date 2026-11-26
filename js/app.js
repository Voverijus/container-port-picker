'use strict';
const MAX_NAMES = 25, MAX_LEN = 20;
const $ = id => document.getElementById(id);

/* ===== Animation timings in seconds (tweak here, or use the Speed dropdown) ===== */
const T = {
  // Intro: containers appear -> helicopter -> ship  (~10 s)
  pop: 1.0, heliArrive: 1.6, attach: 0.7, lift: 1.0, fly: 3.2, lower: 1.4, release: 0.5, heliLeave: 1.6,
  // Each round: shuffle -> crane -> truck -> reveal  (~8 s)
  shuffleSteps: 4, shuffleStep: 0.45,
  craneMove: 0.9, hookDown: 0.7, hookUp: 0.7, traverse: 1.2, hookDownTruck: 0.7,
  truckEnter: 1.4, truckExit: 0.9, truckDrive: 1.2, zoom: 0.5
};

const S = { phase: 'setup', run: 0, skip: false, speed: 1, original: [], remaining: [], winners: [] };
const ABORT = Symbol('abort');
Sound.gate = () => S.skip;

/* ===== Canvas ===== */
const canvas = $('scene'), ctx = canvas.getContext('2d');
const dpr = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = W * dpr; canvas.height = H * dpr;
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  updateConfetti(dt);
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
const wait = sec => tween(sec, () => {}, linear);
const bg = p => { p.catch(() => {}); return p; };      // fire-and-forget (swallows abort)

async function guarded(fn) {
  try { await fn(); }
  catch (e) { if (e !== ABORT) console.error(e); }
  finally { S.skip = false; }
}

/* ===== Name parsing / validation ===== */
function parseNames(text) {
  const errors = [], warnings = [];
  const lines = text.split(/\r?\n/).map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
  let cut = 0;
  const names = lines.map(n => { if (n.length > MAX_LEN) { cut++; return n.slice(0, MAX_LEN).trim(); } return n; });
  if (cut) warnings.push(`${cut} name(s) longer than ${MAX_LEN} characters will be shortened.`);
  if (names.length > MAX_NAMES) errors.push(`Too many names: ${names.length}. Maximum is ${MAX_NAMES}.`);
  const seen = new Set(), dups = new Set();
  names.forEach(n => { const k = n.toLowerCase(); if (seen.has(k)) dups.add(n); else seen.add(k); });
  if (dups.size) errors.push(`Duplicate names: ${[...dups].join(', ')}. Please make each name unique (e.g. "Anna K.").`);
  return { names, errors, warnings };
}
function validate() {
  const r = parseNames($('names').value);
  const counter = $('counter');
  counter.textContent = `${r.names.length}/${MAX_NAMES}`;
  counter.classList.toggle('over', r.names.length > MAX_NAMES);
  const box = $('messages'); box.innerHTML = '';
  const add = (cls, msg) => { const d = document.createElement('div'); d.className = cls; d.textContent = msg; box.appendChild(d); };
  r.errors.forEach(m => add('error', '⛔ ' + m));
  r.warnings.forEach(m => add('warn', '⚠️ ' + m));
  $('loadBtn').disabled = r.errors.length > 0 || r.names.length === 0;
  return r;
}

/* ===== UI ===== */
function setStatus(txt) { const s = $('status'); s.textContent = txt; s.classList.toggle('hidden', !txt); }
function hideBanner() { $('banner').classList.add('hidden'); }
function showBanner(num, name, isLast) {
  $('bannerLabel').textContent = isLast ? `🏆 WINNER #${num} – the last one!` : `🏆 WINNER #${num}`;
  $('bannerName').textContent = name;
  const b = $('banner'); b.classList.remove('hidden');
  b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
}
function renderWinners() {
  const ol = $('winnerList'); ol.innerHTML = '';
  S.winners.forEach(n => { const li = document.createElement('li'); li.textContent = n; ol.appendChild(li); });
  $('noWinners').classList.toggle('hidden', S.winners.length > 0);
}
function setPhase(p) { S.phase = p; updateUI(); }
function updateUI() {
  const ph = S.phase, animating = ph === 'intro' || ph === 'picking';
  $('names').readOnly = ph !== 'setup';
  $('loadBtn').classList.toggle('hidden', ph !== 'setup');
  const pick = $('pickBtn');
  pick.disabled = !(ph === 'ready' || ph === 'revealed');
  pick.textContent = ph === 'intro' ? '⏳ Loading…' : ph === 'picking' ? '⏳ Picking…'
    : ph === 'done' ? '🎉 All picked' : S.winners.length ? '🎲 Pick next winner' : '🎲 Pick a winner';
  $('skipBtn').disabled = !animating;
  $('restartBtn').disabled = ph === 'setup';
  $('namesPanel').classList.toggle('collapsed', ph !== 'setup');      // auto-collapse once the game starts
  $('namesSummary').textContent = ph === 'setup' ? '' : `${S.remaining.length} left`;
  if (ph === 'setup') validate();
  else { $('counter').textContent = `Remaining: ${S.remaining.length}`; $('counter').classList.remove('over'); $('messages').innerHTML = ''; }
}

/* ===== Scene reset ===== */
function resetScene() {
  S.run++; S.skip = false;
  Sound.stopAll();
  resetWorld();
  hideBanner(); setStatus('');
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

/* ===== One round: shuffle -> crane -> truck -> reveal ===== */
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

async function runRound() {
  const w = world, cr = w.crane, tr = w.truck;
  hideBanner();
  const items = w.items, n = items.length;
  const idx = randInt(n), win = items[idx];            // <- the random pick

  // Truck: drive out with previous winner (if any), then come in empty
  const truckTask = bg((async () => {
    if (tr.item) {
      Sound.startLoop('truck');
      const x0 = tr.x;
      await tween(T.truckExit, p => { tr.x = lerp(x0, TRUCK_OFF_X, p); });
      tr.item = null; tr.cScale = 1; tr.glow = false;
      Sound.stopLoop('truck');
    }
    tr.x = TRUCK_OFF_X;
    Sound.startLoop('truck');
    await tween(T.truckEnter, p => { tr.x = lerp(TRUCK_OFF_X, TRUCK_LOAD_X, p); }, easeOut);
    Sound.stopLoop('truck');
  })());

  // Shuffle on the ship
  setStatus('🔀 Shuffling containers on the ship…');
  for (let k = 0; k < T.shuffleSteps; k++) {
    const perm = shuffled([...Array(n).keys()]);        // perm[i] = new slot of item i
    if (k === T.shuffleSteps - 1) {                     // make sure the winner ends up on top of a stack (crane can reach it)
      const c = perm[idx] % w.cols; let top = c;
      for (let i = c; i < n; i += w.cols) top = i;
      if (perm[idx] !== top) { const j = perm.indexOf(top); [perm[idx], perm[j]] = [perm[j], perm[idx]]; }
    }
    await moveItems(perm, T.shuffleStep);
    Sound.thud();
  }

  // Crane picks the winner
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
  w.carried = null; tr.item = win; tr.cScale = 1; tr.glow = false;
  Sound.clank(); Sound.stopLoop('crane');
  const hk = cr.hook;
  bg(tween(T.hookUp, p => { cr.hook = lerp(hk, BEAM_Y + 45, p); }));

  // Truck drives to the announcement zone
  setStatus('🚚 Heading to the winner zone…');
  Sound.startLoop('truck');
  await tween(T.truckDrive, p => { tr.x = lerp(TRUCK_LOAD_X, TRUCK_ANNOUNCE_X, p); });
  Sound.stopLoop('truck'); Sound.horn();
  tr.glow = true;
  await tween(T.zoom, p => { tr.cScale = lerp(1, 2.2, p); }, easeOutBack);

  // Reveal
  S.winners.push(win.name); renderWinners();
  S.remaining = world.items.map(i => i.name);
  $('names').value = S.remaining.join('\n');
  showBanner(S.winners.length, win.name, S.remaining.length === 0);
  spawnConfetti(); Sound.fanfare(); setStatus('');
  setPhase(S.remaining.length ? 'revealed' : 'done');
}

/* ===== Event handlers ===== */
$('names').addEventListener('input', () => { if (S.phase === 'setup') validate(); });
$('sampleBtn').addEventListener('click', () => {
  if (S.phase !== 'setup') return;
  $('names').value = ['Alice', 'Bob', 'Charlie', 'Diana', 'Edward', 'Fiona', 'George', 'Hannah', 'Ivan', 'Julia', 'Kevin', 'Laura'].join('\n');
  validate();
});

$('loadBtn').addEventListener('click', () => {
  const r = validate();
  if (r.errors.length || !r.names.length) return;
  Sound.init();
  S.original = [...r.names]; S.remaining = [...r.names]; S.winners = [];
  renderWinners();
  $('names').value = r.names.join('\n');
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
  $('names').value = S.original.join('\n');
  setPhase('setup');
});

$('clearBtn').addEventListener('click', () => {
  resetScene();
  S.original = []; S.remaining = []; S.winners = [];
  renderWinners();
  $('names').value = '';
  setPhase('setup');
});

$('soundBtn').addEventListener('click', () => {
  Sound.init();
  Sound.setMuted(!Sound.muted);
  $('soundBtn').textContent = Sound.muted ? '🔇 Off' : '🔊 On';
});
$('namesToggle').addEventListener('click', () => $('namesPanel').classList.toggle('collapsed'));
$('speed').addEventListener('change', e => { S.speed = parseFloat(e.target.value) || 1; });

renderWinners();
updateUI();