'use strict';
/* Settings: line name, logo, background photo. Saved in this browser only (localStorage). */
(function () {
  const KEY = 'containerPortPicker.settings.v1';
  const MAX_LINE = 24;
  const DEF = { line: '', logo: null, bg: null, dim: 15, pos: 50 };
  const $ = id => document.getElementById(id);
  const pop = $('settingsPop');
  let st = { ...DEF };

  /* ---------- helpers ---------- */
  function msg(t, bad) { const m = $('spMsg'); m.textContent = t || ''; m.className = 'sp-msg' + (bad ? ' bad' : ''); }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); return true; }
    catch (e) { msg('⚠️ Could not save in this browser (image too large?). It works until you refresh.', true); return false; }
  }
  function readFile(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  }
  function loadImg(src) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
  }

  // Shrink the picture in the browser so it fits into localStorage
  async function shrink(file, kind) {
    const im = await loadImg(await readFile(file));
    const w = im.naturalWidth || 400, h = im.naturalHeight || 400;
    const isSvg = file.type === 'image/svg+xml';
    const s = kind === 'bg'
      ? Math.min(1, 1600 / w)
      : (isSvg ? 400 / Math.max(w, h) : Math.min(1, 400 / Math.max(w, h)));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * s)); cv.height = Math.max(1, Math.round(h * s));
    const cx = cv.getContext('2d');
    if (kind === 'bg') {
      cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
      cx.drawImage(im, 0, 0, cv.width, cv.height);
      let out = '';
      for (const q of [0.82, 0.65, 0.5]) { out = cv.toDataURL('image/jpeg', q); if (out.length < 1.2e6) break; }
      return out;
    }
    cx.drawImage(im, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/png');                     // keeps transparency
  }

  /* ---------- apply to the scene + UI ---------- */
  function applyText() {
    brand.line = st.line.trim() || 'WINNER LINES';
    brand.dim = st.dim; brand.bgPos = st.pos;
  }
  function syncUI() {
    applyText();
    const lp = $('logoPrev'), bp = $('bgPrev');
    lp.classList.toggle('hidden', !st.logo); if (st.logo) lp.src = st.logo;
    bp.classList.toggle('hidden', !st.bg);   if (st.bg) bp.src = st.bg;
    $('logoDel').classList.toggle('hidden', !st.logo);
    $('bgDel').classList.toggle('hidden', !st.bg);
    $('logoPick').textContent = st.logo ? 'Change…' : 'Upload…';
    $('bgPick').textContent = st.bg ? 'Change…' : 'Upload…';
    $('bgDim').disabled = $('bgPos').disabled = !st.bg;
    $('dimVal').textContent = st.dim + '%';
    $('posVal').textContent = st.pos + '%';
  }
  function fillInputs() {
    $('setLine').value = st.line;
    $('bgDim').value = st.dim;
    $('bgPos').value = st.pos;
  }
  async function syncImages() {
    brand.logo = null; brand.bg = null;
    try { if (st.logo) brand.logo = await loadImg(st.logo); } catch (e) { st.logo = null; }
    try { if (st.bg) brand.bg = await loadImg(st.bg); } catch (e) { st.bg = null; }
    syncUI();
  }

  /* ---------- load saved settings ---------- */
  function restore() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (d && typeof d === 'object') {
      st.line = typeof d.line === 'string' ? d.line.slice(0, MAX_LINE) : '';
      st.logo = typeof d.logo === 'string' && d.logo.startsWith('data:image/') ? d.logo : null;
      st.bg = typeof d.bg === 'string' && d.bg.startsWith('data:image/') ? d.bg : null;
      st.dim = Math.min(70, Math.max(0, Number(d.dim) || 0));
      st.pos = Math.min(100, Math.max(0, d.pos === undefined ? 50 : Number(d.pos) || 0));
    }
    fillInputs(); syncUI(); syncImages();
  }

  /* ---------- events ---------- */
  async function onFile(input, key, kind) {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(f.type)) { msg('⛔ Please choose a PNG, JPG, WebP or SVG image.', true); return; }
    if (f.size > 20e6) { msg('⛔ File is too large (max 20 MB).', true); return; }
    try {
      msg('Processing…');
      st[key] = await shrink(f, kind);
      await syncImages();
      if (save()) msg('✅ Saved in this browser.');
    } catch (e) { msg('⛔ Could not read this image.', true); }
  }

  $('setLine').addEventListener('input', e => { st.line = e.target.value.slice(0, MAX_LINE); applyText(); });
  $('setLine').addEventListener('change', () => { if (save()) msg(''); });

  $('logoPick').addEventListener('click', () => $('logoFile').click());
  $('bgPick').addEventListener('click', () => $('bgFile').click());
  $('logoFile').addEventListener('change', e => onFile(e.target, 'logo', 'logo'));
  $('bgFile').addEventListener('change', e => onFile(e.target, 'bg', 'bg'));
  $('logoDel').addEventListener('click', async () => { st.logo = null; await syncImages(); save(); });
  $('bgDel').addEventListener('click', async () => { st.bg = null; await syncImages(); save(); });

  $('bgDim').addEventListener('input', e => { st.dim = +e.target.value; applyText(); $('dimVal').textContent = st.dim + '%'; });
  $('bgPos').addEventListener('input', e => { st.pos = +e.target.value; applyText(); $('posVal').textContent = st.pos + '%'; });
  $('bgDim').addEventListener('change', save);
  $('bgPos').addEventListener('change', save);

  $('spReset').addEventListener('click', async () => {
    st = { ...DEF };
    try { localStorage.removeItem(KEY); } catch (e) {}
    fillInputs(); await syncImages(); msg('Settings reset to default.');
  });

  /* cog + panel arrow */
  $('settingsBtn').addEventListener('click', () => pop.classList.toggle('hidden'));
  $('spClose').addEventListener('click', () => pop.classList.add('hidden'));
  $('chevBtn').addEventListener('click', () => $('namesPanel').classList.toggle('collapsed'));
  document.addEventListener('mousedown', e => {
    if (pop.classList.contains('hidden')) return;
    if (e.target.closest('#settingsPop') || e.target.closest('#settingsBtn')) return;
    pop.classList.add('hidden');
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') pop.classList.add('hidden'); });

  restore();
})();