'use strict';
/* ====================== Layout constants (canvas 1280x640) ====================== */
const W = 1280, H = 640;
const QUAY_Y = 450, QUAY_W = 500, GROUND_Y = QUAY_Y + 4;
const DECK_Y = 430, SHIP_X0 = 500, SHIP_X1 = 1275, SHIP_GX = 845;
const BEAM_Y = 105;
const CW = 80, CH = 36, GAP = 3, PH = 8;               // container w/h, gap, platform height
const QUAY_GX = 250, QUAY_S = 0.6;                      // where the containers wait on the quay
const TRUCK_LOAD_X = 300, TRUCK_ANNOUNCE_X = 175, TRUCK_OFF_X = -340;
const TRUCK_BED_Y = GROUND_Y - 40;
const HELI_HOOK = 38;
const COLORS = ['#c0392b', '#2e6fb7', '#2e8b57', '#e67e22', '#f1c40f', '#7f8c8d', '#8e44ad', '#16a085', '#a0522d', '#d35400'];

/* Branding / settings (filled in by settings.js) */
const brand = { line: 'WINNER LINES', logo: null, bg: null, dim: 15, bgPos: 50 };

/* ====================== Random helpers ====================== */
function randInt(n) {
  if (window.crypto && crypto.getRandomValues) {
    const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n;
  }
  return Math.floor(Math.random() * n);
}
function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ====================== World state ====================== */
const world = {};
function resetWorld() {
  Object.assign(world, {
    t: 0, items: [], cols: 1, rows0: 1,
    group:  { x: QUAY_GX, y: GROUND_Y - PH, s: QUAY_S, bobAmt: 0, frame: 1, visible: false, layer: 'ground' },
    heli:   { x: -250, y: 110, visible: false, attached: false, L: 150 },
    crane:  { tx: 700, hook: BEAM_Y + 45 },
    truck:  { x: TRUCK_OFF_X, item: null, cScale: 1, glow: false, open: 0 },
    carried: null, confetti: [], sparks: []
  });
}
resetWorld();

function layoutFor(n) { const rows = n <= 4 ? 1 : n <= 10 ? 2 : n <= 18 ? 3 : 4; return { rows, cols: Math.ceil(n / rows) }; }
function blockW() { return world.cols * CW + (world.cols - 1) * GAP; }
function blockH(rows) { return rows * CH + (rows - 1) * GAP; }
function slotPos(i) {
  const col = i % world.cols, row = Math.floor(i / world.cols);
  return { x: (col - (world.cols - 1) / 2) * (CW + GAP), y: -row * (CH + GAP) };
}
function makeItems(names) {
  const { rows, cols } = layoutFor(names.length);
  world.cols = cols; world.rows0 = rows;
  const pal = shuffled(COLORS);
  world.items = names.map((name, i) => { const p = slotPos(i); return { name, color: pal[i % pal.length], slot: i, lx: p.x, ly: p.y, pop: 0 }; });
}
function bobY(t) { return Math.sin(t * 1.3) * 2.5; }
function groupWorldY() { return world.group.y + bobY(world.t) * world.group.bobAmt; }
function itemWorld(it) { const g = world.group; return { x: g.x + it.lx * g.s, bottom: groupWorldY() + it.ly * g.s }; }
function heliYFor(L) { return groupWorldY() - (blockH(world.rows0) + 14) * world.group.s - HELI_HOOK - L; }
function syncHeli() {
  const h = world.heli;
  if (!h.attached) return;
  h.x = world.group.x; h.y = heliYFor(h.L);
}

/* ====================== Small drawing helpers ====================== */
function rr(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h); c.lineTo(x + r, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - r); c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}
function blob(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); }

/* Text fitting for the name plate (cached – measuring text is slow) */
const fitCache = new Map();
function computeFit(c, text, maxW, maxH) {
  const font = s => `bold ${s}px "Trebuchet MS", Arial, sans-serif`;
  const maxS = Math.min(maxH * 0.8, 60), minS = maxH * 0.4;
  for (let s = maxS; s >= minS; s -= 0.5) { c.font = font(s); if (c.measureText(text).width <= maxW) return { font: font(s), size: s, lines: [text] }; }
  if (text.includes(' ')) {
    const words = text.split(' ');
    for (let s = maxH * 0.46; s >= maxH * 0.3; s -= 0.5) {
      c.font = font(s);
      let bw = Infinity, ba = '', bb = '';
      for (let k = 1; k < words.length; k++) {
        const a = words.slice(0, k).join(' '), b = words.slice(k).join(' ');
        const w = Math.max(c.measureText(a).width, c.measureText(b).width);
        if (w < bw) { bw = w; ba = a; bb = b; }
      }
      if (bw <= maxW) return { font: font(s), size: s, lines: [ba, bb] };
    }
  }
  c.font = font(minS);
  let t = text;
  while (t.length > 1 && c.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return { font: font(minS), size: minS, lines: [t + '…'] };
}
function getFit(c, text, maxW, maxH) {
  const key = text + '|' + Math.round(maxW) + '|' + Math.round(maxH);
  let r = fitCache.get(key);
  if (!r) { r = computeFit(c, text, maxW, maxH); fitCache.set(key, r); }
  return r;
}

/* ====================== Container ====================== */
function drawContainer(c, it, cx, bottom, scale, glow) {
  if (scale <= 0.01) return;
  c.save();
  c.translate(cx, bottom); c.scale(scale, scale);
  const x = -CW / 2, y = -CH;
  if (glow) { c.shadowColor = '#ffd54a'; c.shadowBlur = 30; }
  c.fillStyle = it.color; c.fillRect(x, y, CW, CH);
  c.shadowBlur = 0; c.shadowColor = 'transparent';
  c.fillStyle = 'rgba(0,0,0,0.16)';
  for (let i = 4; i < CW - 2; i += 5) c.fillRect(x + i, y + 2, 1.4, CH - 4);       // corrugation
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(x, y, CW, 3);
  c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 1.5; c.strokeRect(x + 0.75, y + 0.75, CW - 1.5, CH - 1.5);
  c.fillStyle = '#222';
  [[x, y], [x + CW - 4, y], [x, y + CH - 4], [x + CW - 4, y + CH - 4]].forEach(([a, b]) => c.fillRect(a, b, 4, 4));
  // name plate
  const pw = CW - 14, ph = CH * 0.62, px = -pw / 2, py = y + (CH - ph) / 2;
  c.fillStyle = 'rgba(255,255,255,0.93)'; rr(c, px, py, pw, ph, 3); c.fill();
  const f = getFit(c, it.name, pw - 6, ph - 2);
  c.fillStyle = '#1b1b1b'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = f.font;
  const cy = py + ph / 2;
  if (f.lines.length === 1) c.fillText(f.lines[0], 0, cy + 0.5);
  else { c.fillText(f.lines[0], 0, cy - f.size * 0.55); c.fillText(f.lines[1], 0, cy + f.size * 0.55); }
  c.restore();
}

/* ====================== Background ====================== */
const CLOUDS = [{ x: 100, y: 70, s: 1, v: 8 }, { x: 520, y: 140, s: 0.7, v: 5 }, { x: 900, y: 50, s: 1.2, v: 11 }, { x: 1200, y: 150, s: 0.8, v: 6 }];
function drawSky(c, t) {
  const g = c.createLinearGradient(0, 0, 0, 400);
  g.addColorStop(0, '#4fb0ee'); g.addColorStop(1, '#d9f2ff');
  c.fillStyle = g; c.fillRect(0, 0, W, 400);

  const im = brand.bg;
  if (im && im.naturalWidth) {
    // "cover" crop of the photo into the sky area (W x 400); bgPos moves the visible band up/down
    const iw = im.naturalWidth, ih = im.naturalHeight;
    const s = Math.max(W / iw, 400 / ih), sw = W / s, sh = 400 / s;
    c.drawImage(im, (iw - sw) / 2, (ih - sh) * (brand.bgPos / 100), sw, sh, 0, 0, W, 400);
    if (brand.dim > 0) { c.fillStyle = `rgba(0,0,0,${brand.dim / 100})`; c.fillRect(0, 0, W, 400); }
  } else {
    c.fillStyle = '#fff3b0'; blob(c, 1080, 90, 38);
    c.fillStyle = 'rgba(255,255,255,.92)';
    CLOUDS.forEach(cl => {
      const x = ((cl.x + t * cl.v) % (W + 300)) - 150, s = cl.s;
      blob(c, x, cl.y, 22 * s); blob(c, x + 26 * s, cl.y - 10 * s, 28 * s); blob(c, x + 56 * s, cl.y, 22 * s); blob(c, x + 28 * s, cl.y + 8 * s, 24 * s);
    });
  }
  c.fillStyle = '#8ec9b5'; c.beginPath(); c.moveTo(560, 400);
  [[700, 355], [820, 385], [960, 340], [1100, 380], [1280, 350]].forEach(p => c.lineTo(p[0], p[1]));
  c.lineTo(1280, 400); c.closePath(); c.fill();
}
function drawWave(c, t, y0, amp, wl, speed, color, phase) {
  c.fillStyle = color; c.beginPath(); c.moveTo(0, H);
  for (let x = 0; x <= W; x += 16) c.lineTo(x, y0 + Math.sin(x / wl + t * speed + phase) * amp);
  c.lineTo(W, H); c.closePath(); c.fill();
}
function drawSeaBack(c, t) {
  const g = c.createLinearGradient(0, 395, 0, H);
  g.addColorStop(0, '#3a95c9'); g.addColorStop(1, '#0f4468');
  c.fillStyle = g; c.fillRect(0, 395, W, H - 395);
  drawWave(c, t, 405, 3, 60, 1.2, 'rgba(255,255,255,.10)', 0);
  drawWave(c, t, 430, 3, 90, 0.9, 'rgba(255,255,255,.07)', 2);
}
function drawSeaFront(c, t) {
  drawWave(c, t, 482, 4, 70, 1.5, 'rgba(34,120,180,.80)', 1);
  drawWave(c, t, 512, 5, 110, 1.1, 'rgba(18,86,138,.90)', 3);
}

/* ====================== Ship ====================== */
function drawShip(c, t) {
  c.save(); c.translate(0, bobY(t));
  // hull
  c.beginPath();
  c.moveTo(SHIP_X0 - 14, DECK_Y - 12); c.lineTo(SHIP_X0 + 34, DECK_Y); c.lineTo(SHIP_X1, DECK_Y);
  c.lineTo(SHIP_X1 - 30, DECK_Y + 66); c.lineTo(SHIP_X0 + 60, DECK_Y + 66); c.closePath();
  c.fillStyle = '#22313f'; c.fill();
  c.save(); c.clip(); c.fillStyle = '#b03a2e'; c.fillRect(SHIP_X0 - 20, DECK_Y + 36, SHIP_X1 - SHIP_X0 + 40, 40); c.restore();
  c.fillStyle = '#ecf0f1'; c.fillRect(SHIP_X0 + 40, DECK_Y + 10, SHIP_X1 - SHIP_X0 - 80, 4);

  // line name (shrinks to fit)
  const txt = brand.line || 'WINNER LINES', maxW = 480;
  let fs = 16;
  c.font = `bold ${fs}px Arial`;
  const tw = c.measureText(txt).width;
  if (tw > maxW) { fs = Math.max(8, fs * maxW / tw); c.font = `bold ${fs}px Arial`; }
  c.fillStyle = '#ffffff'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  c.fillText(txt, SHIP_X0 + 90, DECK_Y + 31);

  // cabin (bigger) + upper bridge
  const CX0 = 1150, CX1 = 1268;
  c.fillStyle = '#ecf0f1';
  c.fillRect(CX0, DECK_Y - 96, CX1 - CX0, 96);            // main white wall
  c.fillRect(1166, DECK_Y - 134, 94, 38);                  // upper bridge
  c.fillStyle = 'rgba(0,0,0,.07)'; c.fillRect(CX0, DECK_Y - 96, CX1 - CX0, 3);
  c.fillStyle = '#2c3e50';
  for (let i = 0; i < 5; i++) c.fillRect(1160 + i * 21, DECK_Y - 86, 14, 12);   // cabin windows (top of the wall)
  c.fillRect(1172, DECK_Y - 126, 82, 14);                                       // bridge windows
  // funnel
  c.fillStyle = '#c0392b'; c.fillRect(1226, DECK_Y - 166, 22, 32);
  c.fillStyle = '#111'; c.fillRect(1226, DECK_Y - 166, 22, 6);

  // logo area: below the windows, above the hull line
  const lg = brand.logo;
  if (lg && lg.naturalWidth) {
    const bx = 1157, by = DECK_Y - 66, bw = 104, bh = 58;
    const s = Math.min(bw / lg.naturalWidth, bh / lg.naturalHeight);
    const dw = lg.naturalWidth * s, dh = lg.naturalHeight * s;
    c.drawImage(lg, bx + (bw - dw) / 2, by + (bh - dh) / 2, dw, dh);
  }
  c.restore();
}

/* ====================== Quay + crane ====================== */
function drawQuay(c) {
  c.fillStyle = '#7d838c'; c.fillRect(0, QUAY_Y, QUAY_W, H - QUAY_Y);
  c.fillStyle = '#a9aeb6'; c.fillRect(0, QUAY_Y, QUAY_W, 10);
  c.strokeStyle = 'rgba(0,0,0,.12)'; c.lineWidth = 2;
  for (let x = 0; x < QUAY_W; x += 60) { c.beginPath(); c.moveTo(x, QUAY_Y + 10); c.lineTo(x, H); c.stroke(); }
  c.fillStyle = '#f1c40f'; c.fillRect(QUAY_W - 22, QUAY_Y, 22, 4);
  c.fillStyle = '#222'; [490, 540, 590].forEach(y => blob(c, QUAY_W, y, 10));
  // winner zone sign
  c.fillStyle = '#5d4037'; c.fillRect(45, 250, 6, QUAY_Y - 250); c.fillRect(185, 250, 6, QUAY_Y - 250);
  c.fillStyle = '#1f5f3a'; rr(c, 30, 205, 176, 50, 6); c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = 3; rr(c, 30, 205, 176, 50, 6); c.stroke();
  c.fillStyle = '#fff'; c.font = 'bold 22px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('WINNER ZONE', 118, 231);
}
function drawCraneStructure(c, t) {
  const yel = '#f39c12';
  c.fillStyle = yel; c.fillRect(436, BEAM_Y, 12, QUAY_Y - BEAM_Y); c.fillRect(486, BEAM_Y, 12, QUAY_Y - BEAM_Y);
  c.strokeStyle = '#b9770e'; c.lineWidth = 3; c.beginPath();
  for (let y = BEAM_Y; y < QUAY_Y - 45; y += 45) { c.moveTo(442, y); c.lineTo(492, y + 45); c.moveTo(492, y); c.lineTo(442, y + 45); }
  c.stroke();
  c.fillStyle = yel; c.fillRect(200, BEAM_Y, 1040, 16);
  c.strokeStyle = '#b9770e'; c.lineWidth = 2; c.beginPath();
  for (let x = 200; x < 1236; x += 24) { c.moveTo(x, BEAM_Y + 16); c.lineTo(x + 12, BEAM_Y); c.lineTo(x + 24, BEAM_Y + 16); }
  c.stroke();
  c.fillStyle = '#34495e'; c.fillRect(430, BEAM_Y - 30, 74, 30);
  c.strokeStyle = '#666'; c.lineWidth = 2; c.beginPath(); c.moveTo(467, BEAM_Y - 30); c.lineTo(215, BEAM_Y); c.moveTo(467, BEAM_Y - 30); c.lineTo(1150, BEAM_Y); c.stroke();
  c.fillStyle = `rgba(255,60,60,${0.4 + 0.6 * Math.abs(Math.sin(t * 3))})`; blob(c, 467, BEAM_Y - 36, 5);
}
function drawCraneHook(c) {
  const cr = world.crane;
  c.fillStyle = '#34495e'; c.fillRect(cr.tx - 22, BEAM_Y + 14, 44, 14);
  c.strokeStyle = '#222'; c.lineWidth = 1.5; c.beginPath();
  c.moveTo(cr.tx - 14, BEAM_Y + 28); c.lineTo(cr.tx - 30, cr.hook);
  c.moveTo(cr.tx + 14, BEAM_Y + 28); c.lineTo(cr.tx + 30, cr.hook);
  c.stroke();
  c.fillStyle = '#222'; c.fillRect(cr.tx - 32, cr.hook, 64, 6);
  if (world.carried) drawContainer(c, world.carried, cr.tx, cr.hook + 6 + CH, 1, false);
}

/* ====================== Container block (quay / air / ship) ====================== */
function drawGroup(c) {
  const g = world.group;
  if (!g.visible) return;
  const bw = blockW(), bh0 = blockH(world.rows0);
  c.save(); c.translate(g.x, groupWorldY()); c.scale(g.s, g.s);
  c.fillStyle = '#4d5656'; c.fillRect(-bw / 2 - 20, 0, bw + 40, PH);
  c.fillStyle = '#f1c40f';
  for (let x = -bw / 2 - 16; x < bw / 2 + 16; x += 24) c.fillRect(x, 2, 12, 3);
  if (g.frame > 0.01) {
    const fx = bw / 2 + 12, fy = bh0 + 14;
    c.globalAlpha = g.frame; c.strokeStyle = '#d35400'; c.lineWidth = 4;
    c.beginPath(); c.moveTo(-fx, 0); c.lineTo(-fx, -fy); c.lineTo(fx, -fy); c.lineTo(fx, 0); c.stroke();
    c.globalAlpha = 1;
  }
  world.items.forEach(it => drawContainer(c, it, it.lx, it.ly, it.pop, false));
  c.restore();
}

/* ====================== Truck ====================== */
function drawTruck(c) {
  const tr = world.truck, x = tr.x, gy = GROUND_Y;
  if (x < TRUCK_OFF_X + 5 && !tr.item) return;
  c.save();
  c.fillStyle = '#2c2f33'; c.fillRect(x - 135, gy - 32, 215, 8);
  c.fillStyle = '#596066'; c.fillRect(x - 76, gy - 40, 156, 10);
  c.fillStyle = '#e67e22'; c.beginPath();
  c.moveTo(x - 78, gy - 30); c.lineTo(x - 78, gy - 92); c.lineTo(x - 118, gy - 92); c.lineTo(x - 142, gy - 60); c.lineTo(x - 142, gy - 30); c.closePath(); c.fill();
  c.strokeStyle = '#8a4b0f'; c.lineWidth = 2; c.stroke();
  c.fillStyle = '#aee3ff'; c.beginPath();
  c.moveTo(x - 84, gy - 84); c.lineTo(x - 84, gy - 62); c.lineTo(x - 132, gy - 62); c.lineTo(x - 114, gy - 84); c.closePath(); c.fill();
  c.fillStyle = '#777'; c.fillRect(x - 74, gy - 112, 5, 72);
  c.fillStyle = '#ffe066'; blob(c, x - 139, gy - 42, 4);
  [-108, 20, 60].forEach(dx => {
    const wx = x + dx, wy = gy - 15;
    c.fillStyle = '#111'; blob(c, wx, wy, 15);
    c.fillStyle = '#bbb'; blob(c, wx, wy, 7);
    c.strokeStyle = '#555'; c.lineWidth = 2; c.beginPath();
    for (let k = 0; k < 4; k++) { const a = x / 15 + k * Math.PI / 2; c.moveTo(wx, wy); c.lineTo(wx + Math.cos(a) * 7, wy + Math.sin(a) * 7); }
    c.stroke();
  });
  if (tr.item) {
    const cb = TRUCK_BED_Y - (tr.cScale - 1) * 18;
    drawContainer(c, tr.item, x, cb, tr.cScale, tr.glow);
    drawContainerOpen(c, tr.item, x, cb, tr.cScale, tr.open);
  }
  c.restore();
}

/* ====================== Helicopter ====================== */
function drawHeliCables(c) {
  const h = world.heli, g = world.group;
  if (!h.visible || !h.attached || !g.visible) return;
  const fx = (blockW() / 2 + 12) * g.s, fy = groupWorldY() - (blockH(world.rows0) + 14) * g.s;
  c.strokeStyle = '#222'; c.lineWidth = 2; c.beginPath();
  c.moveTo(h.x, h.y + HELI_HOOK); c.lineTo(g.x - fx, fy);
  c.moveTo(h.x, h.y + HELI_HOOK); c.lineTo(g.x + fx, fy);
  c.stroke();
}
function drawHeli(c, t) {
  const h = world.heli;
  if (!h.visible) return;
  c.save(); c.translate(h.x, h.y);
  c.fillStyle = '#b8322a';
  c.beginPath(); c.moveTo(-25, -8); c.lineTo(-100, -16); c.lineTo(-100, -8); c.lineTo(-25, 12); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(-100, -16); c.lineTo(-108, -34); c.lineTo(-92, -16); c.closePath(); c.fill();
  const a = t * 40;
  c.strokeStyle = 'rgba(40,40,40,.8)'; c.lineWidth = 3; c.beginPath();
  c.moveTo(-104, -24 + Math.sin(a) * 12); c.lineTo(-104, -24 - Math.sin(a) * 12); c.stroke();
  c.fillStyle = '#e74c3c'; c.beginPath(); c.ellipse(0, 0, 46, 28, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#fff'; c.fillRect(-40, 8, 80, 4);
  c.fillStyle = '#aee3ff'; c.beginPath(); c.ellipse(18, -5, 20, 13, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#333'; c.lineWidth = 3; c.beginPath();
  c.moveTo(-40, HELI_HOOK); c.lineTo(44, HELI_HOOK); c.moveTo(-22, 26); c.lineTo(-26, HELI_HOOK); c.moveTo(22, 26); c.lineTo(26, HELI_HOOK); c.stroke();
  c.fillStyle = '#333'; c.fillRect(-3, -40, 6, 14);
  const len = 100 * (0.7 + 0.3 * Math.abs(Math.cos(t * 22)));
  c.fillStyle = 'rgba(30,30,30,.12)'; c.beginPath(); c.ellipse(0, -42, 100, 5, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(30,30,30,.85)'; c.lineWidth = 4; c.beginPath(); c.moveTo(-len, -42); c.lineTo(len, -42); c.stroke();
  c.restore();
}

/* ====================== Confetti ====================== */
function spawnConfetti() {
  const cols = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93', '#fff'];
  for (let i = 0; i < 130; i++) {
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.6, sp = 250 + Math.random() * 450;
    world.confetti.push({ x: TRUCK_ANNOUNCE_X, y: 320, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, s: 6 + Math.random() * 8, color: cols[randInt(cols.length)] });
  }
  for (let i = 0; i < 120; i++) {
    world.confetti.push({ x: Math.random() * W, y: -Math.random() * 300, vx: (Math.random() - 0.5) * 60, vy: 60 + Math.random() * 120, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10, s: 6 + Math.random() * 8, color: cols[randInt(cols.length)] });
  }
}
function updateConfetti(dt) {
  world.confetti.forEach(p => { p.vy += 450 * dt; p.vx *= 0.995; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; });
  world.confetti = world.confetti.filter(p => p.y < H + 30);
}
function drawConfetti(c) {
  world.confetti.forEach(p => {
    c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.color; c.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); c.restore();
  });
}

/* ====================== Container opening + text sparks ====================== */
function drawContainerOpen(c, it, cx, bottom, s, o) {
  if (o <= 0) return;
  const w = CW * s, h = CH * s, top = bottom - h, bh = 170 * o;
  c.save();
  const g = c.createLinearGradient(0, top, 0, top - bh);
  g.addColorStop(0, `rgba(255,236,140,${0.85 * o})`); g.addColorStop(1, 'rgba(255,236,140,0)');
  c.fillStyle = g; c.beginPath();
  c.moveTo(cx - w * 0.38, top); c.lineTo(cx + w * 0.38, top);
  c.lineTo(cx + w * 0.62, top - bh); c.lineTo(cx - w * 0.62, top - bh); c.closePath(); c.fill();
  c.translate(cx - w / 2, top); c.rotate(-o * 1.25);       // lid hinged on the left edge
  c.fillStyle = it.color; c.fillRect(0, -5 * s, w, 5 * s);
  c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 1.5; c.strokeRect(0, -5 * s, w, 5 * s);
  c.restore();
}
function spawnSpark(x0, y0, x1, y1, ch) {
  world.sparks.push({
    x0, y0, x1, y1, x: x0, y: y0, ch, p: 0, sp: 0.7 + Math.random() * 0.5, size: 14 + Math.random() * 10,
    cx: (x0 + x1) / 2 + (Math.random() - 0.5) * 120, cy: Math.min(y0, y1) - 40 - Math.random() * 90
  });
}
function updateSparks(dt) {
  world.sparks.forEach(s => {
    s.p += dt * s.sp;
    const p = Math.min(1, s.p), q = 1 - p;
    s.x = q * q * s.x0 + 2 * q * p * s.cx + p * p * s.x1;
    s.y = q * q * s.y0 + 2 * q * p * s.cy + p * p * s.y1;
  });
  world.sparks = world.sparks.filter(s => s.p < 1);
}
function drawSparks(c) {
  if (!world.sparks.length) return;
  c.save();
  c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = '#ffd54a'; c.shadowBlur = 8; c.fillStyle = '#fff3b0';
  world.sparks.forEach(s => {
    c.globalAlpha = Math.max(0, Math.min(1, (1 - s.p) * 4));
    c.font = `bold ${s.size}px "Courier New", monospace`;
    c.fillText(s.ch, s.x, s.y);
  });
  c.restore();
}

/* ====================== Main render ====================== */
function renderScene(c, t) {
  world.t = t;
  syncHeli();
  drawSky(c, t); drawSeaBack(c, t); drawShip(c, t); drawSeaFront(c, t);
  drawQuay(c); drawCraneStructure(c, t);
  if (world.group.layer !== 'air') drawGroup(c);
  drawTruck(c); drawCraneHook(c);
  if (world.group.layer === 'air') drawGroup(c);
  drawHeliCables(c); drawHeli(c, t); drawConfetti(c); drawSparks(c);
}