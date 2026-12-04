import { SPR, GENS, TYPE_COLORS, defenses, displayName, getEntry, loadIndex, clearCache, FALLBACK_MAX } from './data.js';
import { sfx, voice, canPlayOgg } from './audio.js';

// ---------- helpers ----------
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(n > 999 ? 4 : 3, '0');
const idle = window.requestIdleCallback || ((f) => setTimeout(f, 250));
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/♀/g, 'f').replace(/♂/g, 'm').replace(/[^a-z0-9]/g, '');

const store = {
  get(k, d) { try { const v = localStorage.getItem('dex-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dex-' + k, JSON.stringify(v)); } catch {} },
};

const DEFAULTS = { autoSpeak: true, voice: '', rate: 1, pitch: 0.85, sfx: true, typewriter: true, view: 'art', shiny: false, tab: 'info' };
const settings = { ...DEFAULTS, ...store.get('settings', {}) };
const saveSettings = () => store.set('settings', settings);

const VIEWS = ['art', 'front', 'back', 'home'];
const VIEW_LABEL = { art: 'ART', front: 'FRONT', back: 'BACK', home: '3D' };

const state = {
  on: false,
  id: 1,
  max: FALLBACK_MAX,
  index: [],
  names: store.get('names', {}),
  entry: null,
  flavorIdx: 0,
  token: 0,
  numEntry: '',
  seen: new Set(store.get('seen', [])),
  caught: new Set(store.get('caught', [])),
  panel: 'left',
  gen: -1, // -1 = all, -2 = caught only
  scale: 1,
};

const el = {
  viewport: $('#viewport'), stage: $('#stage'), device: $('#device'),
  lens: $('#lens'), leds: $('#leds'),
  main: $('#mainScreen'), sprite: $('#sprite'), msNum: $('#msNum'), msTags: $('#msTags'), msMsg: $('#msMsg'),
  gsName: $('#gsName'), gsNum: $('#gsNum'), gsTypes: $('#gsTypes'), gsStar: $('#gsStar'),
  dsGenus: $('#dsGenus'), dsGen: $('#dsGen'), dsBody: $('#dsBody'), dsVer: $('#dsVer'),
  data: $('#dataScreen'), tabs: [...document.querySelectorAll('.tab')],
  num: $('#numDisplay'), caughtBtn: $('#caughtBtn'),
  pillShiny: $('.pill.red'),
  search: $('#searchOverlay'), searchInput: $('#searchInput'), chips: $('#genChips'), list: $('#list'), count: $('#searchCount'),
  settings: $('#settingsOverlay'), settingsBody: $('#settingsBody'),
  toast: $('#toast'),
};

const nameOf = (id) => state.names[id] || displayName(state.index[id - 1]?.slug || '') || '???';
const spriteUrl = (id, view, shiny) => {
  const sh = shiny ? 'shiny/' : '';
  switch (view) {
    case 'art': return `${SPR}other/official-artwork/${sh}${id}.png`;
    case 'home': return `${SPR}other/home/${sh}${id}.png`;
    case 'back': return `${SPR}back/${sh}${id}.png`;
    default: return `${SPR}${sh}${id}.png`;
  }
};
const typeBadge = (t) => `<span class="type" style="--c:${TYPE_COLORS[t] || '#777'}">${t.toUpperCase()}</span>`;

// ---------- layout: scale the fixed-size device to the screen ----------
let lastW = 0;
function fit() {
  const w = el.viewport.clientWidth;
  const h = el.viewport.clientHeight;
  // While the on-screen keyboard is up only the height changes; don't shrink the device.
  if (document.activeElement?.tagName === 'INPUT' && w === lastW) return;
  lastW = w;
  const portrait = h > w;
  document.body.classList.toggle('portrait', portrait);
  const sw = portrait ? 650 : 1240;
  const sh = 880;
  state.scale = Math.min(w / sw, h / sh);
  el.stage.style.setProperty('--s', state.scale);
}
window.addEventListener('resize', fit);
window.addEventListener('orientationchange', () => setTimeout(fit, 250));
fit();

// ---------- small UI bits ----------
let toastTimer;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1600);
}
const setBusy = (on) => el.leds.classList.toggle('busy', on);
const setTalking = (on) => el.lens.classList.toggle('talk', on);
let blipTimer;
function blip() {
  el.lens.classList.add('blip');
  clearTimeout(blipTimer);
  blipTimer = setTimeout(() => el.lens.classList.remove('blip'), 90);
}

// typewriter for the description screen
let typeTimer;
const caret = document.createElement('span');
caret.className = 'caret';
function typeText(text, { cursor = false } = {}) {
  clearInterval(typeTimer);
  const body = el.dsBody;
  body.dataset.full = text;
  body.scrollTop = 0;
  if (!settings.typewriter || cursor) {
    body.textContent = text;
    if (cursor) body.appendChild(caret);
    return;
  }
  let i = 0;
  const step = () => {
    i = Math.min(text.length, i + 2);
    body.textContent = text.slice(0, i);
    if (i < text.length) body.appendChild(caret);
    else clearInterval(typeTimer);
  };
  step();
  typeTimer = setInterval(step, 18);
}
function finishType() {
  clearInterval(typeTimer);
  if (el.dsBody.dataset.full != null) el.dsBody.textContent = el.dsBody.dataset.full;
}

// ---------- sprite on the main screen ----------
let spriteToken = 0;
function loadSprite(id) {
  const tok = ++spriteToken;
  const chain = [
    { url: spriteUrl(id, settings.view, settings.shiny), view: settings.view, shiny: settings.shiny },
    { url: spriteUrl(id, settings.view, false), view: settings.view, shiny: false },
    { url: spriteUrl(id, 'art', settings.shiny), view: 'art', shiny: settings.shiny },
    { url: spriteUrl(id, 'art', false), view: 'art', shiny: false },
    { url: spriteUrl(id, 'front', false), view: 'front', shiny: false },
  ].filter((c, i, a) => a.findIndex((x) => x.url === c.url) === i);

  el.sprite.classList.remove('shown');
  el.main.classList.add('scanning');
  el.msMsg.textContent = '';
  const slow = setTimeout(() => { if (tok === spriteToken) el.msMsg.textContent = 'SCANNING…'; }, 350);

  let i = 0;
  const tryNext = () => {
    if (tok !== spriteToken) return;
    if (i >= chain.length) {
      clearTimeout(slow);
      el.main.classList.remove('scanning');
      el.msMsg.textContent = 'NO IMAGE\nDATA';
      el.msTags.innerHTML = '';
      return;
    }
    const c = chain[i];
    const img = new Image();
    img.onload = () => {
      if (tok !== spriteToken) return;
      clearTimeout(slow);
      el.sprite.src = c.url;
      el.sprite.classList.toggle('pixel', c.view === 'front' || c.view === 'back');
      el.main.classList.remove('scanning');
      el.msMsg.textContent = '';
      el.msTags.innerHTML = `<span>${VIEW_LABEL[c.view]}</span>${c.shiny ? '<span class="shiny">SHINY</span>' : ''}`;
      requestAnimationFrame(() => el.sprite.classList.add('shown'));
    };
    img.onerror = () => { i++; tryNext(); };
    img.src = c.url;
  };
  tryNext();
}

// ---------- rendering ----------
function fitName(name) {
  el.gsName.textContent = name.toUpperCase();
  el.gsName.classList.toggle('long', name.length > 11 && name.length <= 14);
  el.gsName.classList.toggle('xlong', name.length > 14);
}

function updateNum(err = false) {
  el.num.classList.toggle('typing', !!state.numEntry);
  el.num.classList.toggle('err', err);
  el.num.textContent = 'No.' + (state.numEntry ? state.numEntry.padEnd(state.max > 999 ? 4 : 3, '_') : pad(state.id));
}

function updateCaught() {
  const c = state.caught.has(state.id);
  el.caughtBtn.classList.toggle('on', c);
  el.gsStar.classList.toggle('on', c);
}

function renderQuick(id) {
  el.msNum.textContent = 'No.' + pad(id);
  el.gsNum.textContent = 'No.' + pad(id);
  fitName(nameOf(id));
  el.gsTypes.innerHTML = '';
  el.dsGenus.textContent = '';
  el.dsGen.textContent = '';
  el.dsVer.textContent = '';
  typeText('ACCESSING DATABASE', { cursor: true });
  el.data.classList.add('dim');
  loadSprite(id);
  updateNum();
  updateCaught();
}

function render(e) {
  state.entry = e;
  state.flavorIdx = 0;
  if (state.names[e.id] !== e.name) {
    state.names[e.id] = e.name;
    store.set('names', state.names);
    const row = rowFor(e.id);
    if (row) row.querySelector('.rm').textContent = e.name;
  }
  fitName(e.name);
  el.gsTypes.innerHTML = e.types.map(typeBadge).join('');
  el.dsGenus.textContent = (e.genus || 'Unknown Pokémon').toUpperCase();
  el.dsGen.textContent = `GEN ${e.generation}${e.legendary ? ' · LEGEND' : e.mythical ? ' · MYTHIC' : ''}`;
  el.data.classList.remove('dim');
  showFlavor();
  renderTab();
  markSeen(e.id);
}

function renderError() {
  state.entry = null;
  el.dsGenus.textContent = 'ERROR';
  typeText('NO SIGNAL. Unable to reach the Pokémon database. Check your connection and try again.');
  el.data.classList.remove('dim');
  el.data.innerHTML = `<div class="pane"><div class="empty">CONNECTION LOST<button class="retry" data-act="retry">RETRY</button></div></div>`;
  sfx.error();
}

function showFlavor() {
  const e = state.entry;
  if (!e) return;
  const n = e.flavors.length;
  const f = e.flavors[state.flavorIdx];
  el.dsVer.textContent = n ? `${f.version.toUpperCase()}  ${state.flavorIdx + 1}/${n}` : '';
  typeText(f ? f.text : 'No Pokédex entry recorded for this species yet.');
}

// ----- data screen tabs -----
const STAT_LABEL = { hp: 'HP', attack: 'ATK', defense: 'DEF', 'special-attack': 'SP.ATK', 'special-defense': 'SP.DEF', speed: 'SPEED' };

function infoHTML(e) {
  const m = e.height / 10;
  const inches = Math.round(e.height * 3.937);
  const kg = e.weight / 10;
  const gender = e.genderRate < 0 ? 'Genderless' : `♂ ${100 - e.genderRate * 12.5}%  ♀ ${e.genderRate * 12.5}%`;
  const abil = e.abilities.map((a) => a.hidden ? `<span class="hid">${esc(a.name)} (hidden)</span>` : esc(a.name)).join(', ');
  return `<dl class="kv">
    <dt>HEIGHT</dt><dd>${m.toFixed(1)} m  (${Math.floor(inches / 12)}'${String(inches % 12).padStart(2, '0')}")</dd>
    <dt>WEIGHT</dt><dd>${kg.toFixed(1)} kg  (${(kg * 2.20462).toFixed(1)} lbs)</dd>
    <dt>ABILITIES</dt><dd>${abil}</dd>
    <dt>GENDER</dt><dd>${gender}</dd>
    <dt>EGG GROUP</dt><dd>${esc(e.eggGroups.join(', ') || '—')}</dd>
    <dt>CATCH RATE</dt><dd>${e.captureRate} / 255</dd>
    ${e.habitat ? `<dt>HABITAT</dt><dd>${esc(e.habitat)}</dd>` : ''}
  </dl>`;
}

function statsHTML(e) {
  const total = e.stats.reduce((s, x) => s + x.base, 0);
  const rows = e.stats.map((s) => {
    const cls = s.base < 50 ? 'lo' : s.base < 80 ? 'mid' : s.base < 110 ? 'hi' : 'top';
    const w = Math.min(100, (s.base / 180) * 100).toFixed(1);
    return `<span class="sl">${STAT_LABEL[s.key] || s.key.toUpperCase()}</span><span class="sv">${s.base}</span><div class="bar"><i class="${cls}" data-w="${w}%"></i></div>`;
  }).join('');
  return `<div class="stats">${rows}<div class="tot"><span>TOTAL</span><span>${total}</span></div></div>`;
}

function evoHTML(e) {
  const root = e.evo;
  if (!root) return `<div class="empty">NO EVOLUTION DATA</div>`;
  const levels = [];
  for (let cur = [root]; cur.length; cur = cur.flatMap((n) => n.to)) levels.push(cur);
  const mon = (n) => `<button class="evo-mon ${n.id === e.id ? 'cur' : ''}" data-act="goto" data-goto="${n.id}">
      <img src="${SPR}${n.id}.png" data-id="${n.id}" alt="" loading="lazy" decoding="async">
      <span class="em-name">${esc(nameOf(n.id))}</span>${n.cond ? `<span class="em-cond">${esc(n.cond)}</span>` : ''}</button>`;
  const cols = levels.map((lvl, i) =>
    (i ? '<div class="evo-arrow">▶</div>' : '') +
    `<div class="evo-col" style="--cols:${lvl.length <= 2 ? 1 : Math.ceil(lvl.length / 2)}">${lvl.map(mon).join('')}</div>`).join('');
  return `<div class="evo">${cols}</div>${levels.length === 1 ? '<div class="evo-note">DOES NOT EVOLVE</div>' : ''}`;
}

function typeHTML(e) {
  const d = defenses(e.types);
  const groups = [[4, '4×'], [2, '2×'], [0.5, '½×'], [0.25, '¼×'], [0, '0×']];
  const body = groups.map(([m, label]) => {
    const ts = Object.keys(d).filter((t) => d[t] === m);
    return ts.length ? `<div class="tgroup"><span class="tm">${label}</span><div class="tl">${ts.map(typeBadge).join('')}</div></div>` : '';
  }).join('');
  return `<div class="thead">DAMAGE TAKEN — ${e.types.map((t) => t.toUpperCase()).join(' / ')}</div>${body}`;
}

function renderTab() {
  el.tabs.forEach((t) => {
    const on = t.dataset.tab === settings.tab;
    t.classList.toggle('on', on);
    t.setAttribute('aria-selected', on);
  });
  const e = state.entry;
  if (!e) return;
  const html = { info: infoHTML, stats: statsHTML, evo: evoHTML, type: typeHTML }[settings.tab](e);
  el.data.innerHTML = `<div class="pane">${html}</div>`;
  if (settings.tab === 'stats') {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.data.querySelectorAll('.bar i').forEach((b) => { b.style.width = b.dataset.w; });
    }));
  }
  if (settings.tab === 'evo') {
    el.data.querySelector('.evo-mon.cur')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
}

// ---------- navigation ----------
let loadTimer;
function go(id, { sound = 'nav', delay = 120 } = {}) {
  if (!state.on) return;
  if (id < 1) id = state.max;
  if (id > state.max) id = 1;
  if (sound) sfx[sound]();
  state.id = id;
  state.numEntry = '';
  state.entry = null;
  history.replaceState(null, '', '#' + id);
  store.set('last', id);
  voice.stop();
  setTalking(false);
  renderQuick(id);

  const tok = ++state.token;
  clearTimeout(loadTimer);
  setBusy(true);
  loadTimer = setTimeout(async () => {
    try {
      const e = await getEntry(id);
      if (tok !== state.token) return;
      render(e);
      if (settings.autoSpeak) speak();
      prefetch(id);
    } catch (err) {
      if (tok !== state.token) return;
      console.warn(err);
      renderError();
    } finally {
      if (tok === state.token) setBusy(false);
    }
  }, delay);
}

function prefetch(id) {
  idle(() => {
    for (const n of [id + 1, id - 1]) {
      if (n < 1 || n > state.max) continue;
      getEntry(n).catch(() => {});
      new Image().src = spriteUrl(n, settings.view, settings.shiny);
    }
  });
}

function markSeen(id) {
  if (state.seen.has(id)) return;
  state.seen.add(id);
  store.set('seen', [...state.seen]);
  rowFor(id)?.classList.add('seen');
}

// ---------- voice + cry ----------
function speechText(e) {
  const f = e.flavors[state.flavorIdx];
  const name = e.name.replace('♀', ' female').replace('♂', ' male');
  return [name + '.', e.genus ? `The ${e.genus}.` : '', f ? f.text : ''].join(' ').trim();
}
const voiceOpts = (immediate) => ({
  name: settings.voice, rate: settings.rate, pitch: settings.pitch, immediate,
  onstart: () => setTalking(true), onend: () => setTalking(false), onword: blip,
  onfail: (why) => {
    setTalking(false);
    // Auto-speak failures stay quiet until speech has worked once; taps always explain.
    if (immediate || voice.everStarted) toast(`VOICE FAILED: ${why.toUpperCase()}`);
  },
});
/** immediate: true when called directly from a tap (iOS needs speak() inside the gesture). */
function speak(immediate = false) {
  const e = state.entry;
  if (!e) return;
  if (!voice.supported) { toast('VOICE NOT SUPPORTED'); return; }
  voice.speak(speechText(e), voiceOpts(immediate));
}
function toggleSpeak() {
  if (voice.speaking) { voice.stop(); setTalking(false); }
  else if (state.entry) { speak(true); }
  else sfx.error();
}

let cryAudio;
function playCry() {
  const e = state.entry;
  if (!e?.cry) { sfx.error(); toast('NO CRY DATA'); return; }
  if (!canPlayOgg) { sfx.error(); toast('CRIES NEED OGG AUDIO SUPPORT'); return; }
  cryAudio?.pause();
  cryAudio = new Audio(e.cry);
  cryAudio.volume = 0.5;
  setTalking(true);
  cryAudio.onended = cryAudio.onerror = () => { if (!voice.speaking) setTalking(false); };
  cryAudio.play().catch(() => { setTalking(false); toast('CRY UNAVAILABLE'); });
}

// ---------- number keypad ----------
function keyDigit(d) {
  sfx.key();
  const maxLen = String(state.max).length;
  if (state.numEntry.length >= maxLen) state.numEntry = '';
  state.numEntry += d;
  if (state.numEntry === '0') state.numEntry = '';
  updateNum();
  if (state.numEntry.length === maxLen) setTimeout(submitNum, 180);
}
function submitNum() {
  if (!state.numEntry) { sfx.error(); return; }
  const n = parseInt(state.numEntry, 10);
  if (n >= 1 && n <= state.max) { go(n, { sound: 'ok' }); return; }
  sfx.error();
  toast(`RANGE 1–${state.max}`);
  updateNum(true);
  setTimeout(() => { state.numEntry = ''; updateNum(); }, 700);
}
function clearNum() {
  sfx.key();
  state.numEntry = state.numEntry.slice(0, -1);
  updateNum();
}

// ---------- portrait flip ----------
function flip(to) {
  const next = to || (state.panel === 'left' ? 'right' : 'left');
  if (next === state.panel) return;
  sfx.click();
  el.device.classList.add('flip-out');
  setTimeout(() => {
    state.panel = next;
    el.device.dataset.panel = next;
    el.device.classList.remove('flip-out');
    el.device.classList.add('flip-in');
    void el.device.offsetWidth;
    el.device.classList.remove('flip-in');
  }, 180);
}

// ---------- search overlay ----------
let rows = [];
const rowFor = (id) => rows[id - 1];

function buildList() {
  const frag = document.createDocumentFragment();
  rows = state.index.map(({ id }) => {
    const b = document.createElement('button');
    b.className = 'row';
    b.dataset.act = 'goto';
    b.dataset.goto = id;
    if (state.seen.has(id)) b.classList.add('seen');
    if (state.caught.has(id)) b.classList.add('caught');
    b.innerHTML = `<img data-id="${id}" alt="" loading="lazy" decoding="async"><span class="rt"><span class="rn">No.${pad(id)}</span><span class="rm"></span></span><span class="rs">★</span>`;
    b.querySelector('.rm').textContent = nameOf(id);
    frag.appendChild(b);
    return b;
  });
  el.list.replaceChildren(frag);
  // Set image sources lazily (only once the list is first opened)
  el.list.dataset.imgs = '';

  const chips = [['ALL', -1], ...GENS.map((g, i) => [g.label, i]), ['<span class="star">★</span> CAUGHT', -2]];
  el.chips.innerHTML = chips.map(([l, v]) => `<button class="chip" data-act="gen" data-gen="${v}">${l}</button>`).join('');
}

function applyFilter() {
  const q = norm(el.searchInput.value);
  const isNum = /^\d+$/.test(q);
  const g = GENS[state.gen];
  let count = 0;
  for (const row of rows) {
    const id = +row.dataset.goto;
    let ok = true;
    if (g) ok = id >= g.lo && id <= g.hi;
    if (ok && state.gen === -2) ok = state.caught.has(id);
    if (ok && q) ok = isNum ? String(id).includes(String(+q)) : norm(nameOf(id)).includes(q);
    row.hidden = !ok;
    if (ok) count++;
  }
  el.chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', +c.dataset.gen === state.gen));
  el.count.textContent = `${count} FOUND   ·   SEEN ${state.seen.size}   ·   CAUGHT ${state.caught.size}`;
}

function openSearch() {
  sfx.click();
  voice.stop(); setTalking(false);
  if (!el.list.dataset.imgs) {
    rows.forEach((r) => { r.querySelector('img').src = `${SPR}${r.dataset.goto}.png`; });
    el.list.dataset.imgs = '1';
  }
  rows.forEach((r) => r.classList.toggle('cur', +r.dataset.goto === state.id));
  el.search.hidden = false;
  applyFilter();
  const cur = rowFor(state.id);
  if (cur && !cur.hidden) cur.scrollIntoView({ block: 'center' });
  // Avoid popping the keyboard on touch devices; focus on desktop.
  if (!matchMedia('(pointer: coarse)').matches) el.searchInput.focus();
}

function closeOverlays() {
  el.search.hidden = true;
  el.settings.hidden = true;
  if (document.activeElement?.blur) document.activeElement.blur();
  setTimeout(fit, 50);
}

el.searchInput.addEventListener('input', applyFilter);
el.searchInput.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const q = el.searchInput.value.trim();
  const visible = rows.filter((r) => !r.hidden);
  let target = null;
  if (/^\d+$/.test(q) && +q >= 1 && +q <= state.max) target = +q;
  else if (visible.length) target = +(visible.find((r) => norm(nameOf(+r.dataset.goto)) === norm(q)) || visible[0]).dataset.goto;
  if (target) { closeOverlays(); go(target, { sound: 'ok' }); } else sfx.error();
});

// broken thumbnails (newer species lack pixel sprites) fall back to artwork
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName === 'IMG' && img.dataset.id && !img.dataset.fb) {
    img.dataset.fb = '1';
    img.src = `${SPR}other/official-artwork/${img.dataset.id}.png`;
  }
}, true);

// ---------- settings overlay ----------
function soundStatus() {
  const parts = [
    `AUDIO ${sfx.state.toUpperCase()}`,
    voice.supported ? `${voice.voices.length} VOICES` : 'NO SPEECH',
    `VOICE: ${(voice.pick(settings.voice)?.name || 'DEFAULT').toUpperCase()}`,
    `CRIES ${canPlayOgg ? 'OK' : 'UNSUPPORTED'}`,
  ];
  if (voice.lastError) parts.push(`LAST ERROR: ${voice.lastError.toUpperCase()}`);
  return parts.join(' · ');
}
function renderSettings() {
  const tog = (k) => `<button class="tog ${settings[k] ? 'on' : ''}" data-act="toggle-set" data-key="${k}">${settings[k] ? 'ON' : 'OFF'}</button>`;
  const voiceOpts = ['<option value="">AUTO</option>', ...voice.voices.map((v) =>
    `<option value="${esc(v.name)}" ${v.name === settings.voice ? 'selected' : ''}>${esc(v.name)} · ${esc(v.lang)}</option>`)].join('');
  el.settingsBody.innerHTML = `
    <div class="set-row"><span>AUTO VOICE</span>${tog('autoSpeak')}</div>
    <div class="set-row"><span>VOICE</span>${voice.supported ? `<select id="voiceSel">${voiceOpts}</select><button class="wbtn" data-act="test-voice">TEST</button>` : '<em>Not supported on this browser</em>'}</div>
    <div class="set-row"><span>SPEED</span><input type="range" min="0.6" max="1.5" step="0.05" value="${settings.rate}" data-range="rate"><b>${settings.rate.toFixed(2)}</b></div>
    <div class="set-row"><span>PITCH</span><input type="range" min="0.4" max="1.6" step="0.05" value="${settings.pitch}" data-range="pitch"><b>${settings.pitch.toFixed(2)}</b></div>
    <div class="set-row"><span>BEEPS</span>${tog('sfx')}</div>
    <div class="set-row"><span>TYPE TEXT</span>${tog('typewriter')}</div>
    <div class="set-row"><span>SOUND CHECK</span><button class="wbtn" data-act="test-beep">BEEP</button><small class="diag">${esc(soundStatus())}</small></div>
    <div class="set-row"><span>DATA CACHE</span><button class="wbtn" data-act="clear-cache">CLEAR</button></div>
    <p class="credit">Data &amp; images from PokéAPI (pokeapi.co). Unofficial fan project — not affiliated with Nintendo, Game Freak or The Pokémon Company.</p>`;
}
function openSettings() {
  sfx.click();
  renderSettings();
  el.settings.hidden = false;
}
el.settingsBody.addEventListener('input', (e) => {
  const r = e.target.closest('[data-range]');
  if (!r) return;
  settings[r.dataset.range] = +r.value;
  r.nextElementSibling.textContent = (+r.value).toFixed(2);
  saveSettings();
});
el.settingsBody.addEventListener('change', (e) => {
  if (e.target.id === 'voiceSel') { settings.voice = e.target.value; saveSettings(); }
});
voice.init(() => { if (!el.settings.hidden) renderSettings(); });

// ---------- power on ----------
async function boot() {
  if (state.on) return;
  sfx.unlock();
  voice.unlock();
  sfx.enabled = settings.sfx;
  state.on = true;
  document.body.classList.remove('off');
  document.body.classList.add('booting');
  sfx.boot();
  setTimeout(() => document.body.classList.remove('booting'), 1300);
  el.pillShiny.classList.toggle('on', settings.shiny);
  renderTab();
  await indexReady;
  const fromHash = parseInt(location.hash.replace(/\D/g, ''), 10);
  const start = fromHash >= 1 && fromHash <= state.max ? fromHash : store.get('last', 1);
  setTimeout(() => go(start, { sound: null, delay: 0 }), 500);
}

// ---------- actions ----------
const actions = {
  power: boot,
  speak: toggleSpeak,
  cry: playCry,
  shiny() {
    settings.shiny = !settings.shiny; saveSettings();
    el.pillShiny.classList.toggle('on', settings.shiny);
    sfx.toggle(settings.shiny);
    toast(settings.shiny ? '★ SHINY ON' : 'SHINY OFF');
    loadSprite(state.id);
  },
  view() {
    settings.view = VIEWS[(VIEWS.indexOf(settings.view) + 1) % VIEWS.length]; saveSettings();
    sfx.click();
    toast(`VIEW: ${VIEW_LABEL[settings.view]}`);
    loadSprite(state.id);
  },
  caught() {
    const id = state.id;
    const has = state.caught.has(id);
    has ? state.caught.delete(id) : state.caught.add(id);
    store.set('caught', [...state.caught]);
    rowFor(id)?.classList.toggle('caught', !has);
    sfx.toggle(!has);
    toast(has ? 'RELEASED' : `${nameOf(id).toUpperCase()} CAUGHT!`);
    updateCaught();
  },
  settings: openSettings,
  'ver-prev'() { stepFlavor(-1); },
  'ver-next'() { stepFlavor(1); },
  tab(b) { sfx.click(); settings.tab = b.dataset.tab; saveSettings(); renderTab(); },
  key(b) { keyDigit(b.dataset.key); },
  clr: clearNum,
  go: submitNum,
  random() { go(1 + Math.floor(Math.random() * state.max), { sound: 'ok' }); },
  search: openSearch,
  close() { sfx.click(); closeOverlays(); },
  goto(b) {
    const id = +b.dataset.goto;
    closeOverlays();
    if (id === state.id && state.entry) { sfx.click(); return; }
    go(id);
  },
  gen(b) { sfx.click(); state.gen = +b.dataset.gen; applyFilter(); el.list.scrollTop = 0; },
  flip() { flip(); },
  retry() { go(state.id); },
  'toggle-set'(b) {
    const k = b.dataset.key;
    settings[k] = !settings[k]; saveSettings();
    if (k === 'sfx') sfx.enabled = settings.sfx;
    if (k === 'autoSpeak' && !settings.autoSpeak) { voice.stop(); setTalking(false); }
    sfx.toggle(settings[k]);
    renderSettings();
  },
  'test-beep'() {
    sfx.unlock();
    sfx.ok();
    setTimeout(renderSettings, 300);
  },
  'test-voice'() {
    voice.speak('Pokédex voice check. All systems operational.', {
      ...voiceOpts(true),
      onend: () => { setTalking(false); renderSettings(); },
      onfail: (why) => { setTalking(false); toast(`VOICE FAILED: ${why.toUpperCase()}`); renderSettings(); },
    });
  },
  async 'clear-cache'() {
    await clearCache();
    sfx.ok();
    toast('CACHE CLEARED');
  },
};

function stepFlavor(dir) {
  const e = state.entry;
  if (!e || e.flavors.length < 2) { sfx.error(); return; }
  sfx.click();
  state.flavorIdx = (state.flavorIdx + dir + e.flavors.length) % e.flavors.length;
  const wasSpeaking = voice.speaking;
  showFlavor();
  if (wasSpeaking) speak(true);
}

// Hardware-style buttons act on touch-down, like the real device, instead of waiting for
// iOS to deliver the click when the finger lifts. Excluded: speech/cry/power (iOS only
// allows audio from a completed tap) and anything inside scrolling lists (so a scroll
// never selects a row).
const INSTANT = '.key, .wbtn, .ybtn, .pill, .tab, .mini, .flip-tab, .chip, .ds-foot button, .tog';
const ON_LIFT_BEEP = '[data-act="speak"], [data-act="cry"]';
const AUDIO_ON_LIFT = '[data-act="test-voice"], [data-act="test-beep"]';
let swallowClick = false;

document.addEventListener('pointerdown', (e) => {
  swallowClick = false;
  if (!state.on || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.matches(ON_LIFT_BEEP)) { sfx.click(); return; } // instant feedback, action on lift
  if (!b.matches(INSTANT) || b.matches(AUDIO_ON_LIFT) || b.disabled) return;
  // The click iOS sends on lift would land on whatever this action reveals: ignore it.
  swallowClick = true;
  actions[b.dataset.act]?.(b, e);
}, true);

document.addEventListener('click', (e) => {
  if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); return; }
  if (e.target.classList.contains('overlay')) { sfx.click(); closeOverlays(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (!state.on && b.dataset.act !== 'power') return;
  actions[b.dataset.act]?.(b, e);
});

// tap the description to skip the typewriter
$('#dsBody').addEventListener('click', finishType);

// pressed state that works reliably on iOS
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button');
  if (b) b.classList.add('pressed');
}, { passive: true });
const release = () => document.querySelectorAll('.pressed').forEach((b) => b.classList.remove('pressed'));
document.addEventListener('pointerup', release, { passive: true });
document.addEventListener('pointercancel', release, { passive: true });

// D-pad with hold-to-repeat
document.querySelectorAll('.dpad [data-dir]').forEach((btn) => {
  const step = +btn.dataset.dir;
  let t1, t2;
  const stop = () => { clearTimeout(t1); clearInterval(t2); };
  btn.addEventListener('pointerdown', (e) => {
    if (!state.on) return;
    e.preventDefault();
    try { btn.setPointerCapture(e.pointerId); } catch {}
    go(state.id + step);
    stop();
    t1 = setTimeout(() => { t2 = setInterval(() => go(state.id + step, { sound: 'tick', delay: 220 }), 110); }, 400);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => btn.addEventListener(ev, stop));
});

// swipe the main screen to browse, tap it to hear the cry
let swipe = null;
el.main.addEventListener('pointerdown', (e) => {
  if (!state.on) return;
  swipe = { x: e.clientX, y: e.clientY, id: e.pointerId };
  try { el.main.setPointerCapture(e.pointerId); } catch {}
  el.sprite.classList.add('dragging');
});
el.main.addEventListener('pointermove', (e) => {
  if (!swipe || e.pointerId !== swipe.id) return;
  const dx = (e.clientX - swipe.x) / state.scale;
  el.sprite.style.setProperty('--dx', `${Math.max(-120, Math.min(120, dx * 0.7))}px`);
});
const endSwipe = (e, cancelled) => {
  if (!swipe || e.pointerId !== swipe.id) return;
  const dx = (e.clientX - swipe.x) / state.scale;
  const dy = (e.clientY - swipe.y) / state.scale;
  swipe = null;
  el.sprite.classList.remove('dragging');
  el.sprite.style.setProperty('--dx', '0px');
  if (cancelled) return;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(state.id + (dx < 0 ? 1 : -1));
  else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) playCry();
};
el.main.addEventListener('pointerup', (e) => endSwipe(e, false));
el.main.addEventListener('pointercancel', (e) => endSwipe(e, true));

// keyboard (desktop / iPad with keyboard)
document.addEventListener('keydown', (e) => {
  if (e.target.matches?.('input, select, textarea')) {
    if (e.key === 'Escape') closeOverlays();
    return;
  }
  if (!state.on) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); boot(); } return; }
  if (!el.search.hidden || !el.settings.hidden) { if (e.key === 'Escape') closeOverlays(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (k === 'ArrowRight') go(state.id + 1);
  else if (k === 'ArrowLeft') go(state.id - 1);
  else if (k === 'ArrowUp') go(state.id - 10);
  else if (k === 'ArrowDown') go(state.id + 10);
  else if (/^\d$/.test(k)) keyDigit(k);
  else if (k === 'Enter') submitNum();
  else if (k === 'Backspace') clearNum();
  else if (k === ' ' || k === 'v') toggleSpeak();
  else if (k === 'c') playCry();
  else if (k === 's') actions.shiny();
  else if (k === 'r') actions.random();
  else if (k === '/' || k === 'f') { e.preventDefault(); openSearch(); }
  else if (k === 'Tab' && document.body.classList.contains('portrait')) { e.preventDefault(); flip(); }
  else return;
  e.preventDefault();
});

window.addEventListener('hashchange', () => {
  const n = parseInt(location.hash.replace(/\D/g, ''), 10);
  if (state.on && n >= 1 && n <= state.max && n !== state.id) go(n);
});

// iOS: enable :active styles and keep the page from rubber-banding
document.addEventListener('touchstart', () => {}, { passive: true });

// iOS only (re)starts audio inside real gestures (touchend / click / key), and suspends it
// again after a screen lock or app switch, so re-unlock on every gesture once powered on.
const regainAudio = () => { if (state.on) sfx.unlock(); };
['touchend', 'click', 'keydown'].forEach((t) => document.addEventListener(t, regainAudio, { capture: true, passive: true }));
document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---------- start ----------
const indexReady = loadIndex().then((list) => {
  state.index = list;
  state.max = list.length ? list[list.length - 1].id : FALLBACK_MAX;
  buildList();
});
updateNum();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
