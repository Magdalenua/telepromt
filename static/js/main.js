import { $, $$, on, load, save, countWords, fmtDuration, relTime, escapeHtml, icon, copyText, request, sendJSON, CLIENT_ID } from './util.js';
import { settings, saveSettings, DEFAULTS, GROUPS, PRESETS, LOOK, estimateWpm } from './state.js';
import * as library from './library.js';
import { importFile, fileTitle } from './importers.js';
import { enterPrompter, exitPrompter, isActive, updateText, takeLead, acceptLead, followState, postState, refreshStyles } from './prompter.js';
import { renderKeymap, resetKeys, keysFor, ACTIONS } from './keys.js';
import { initPreview, schedulePreview } from './preview.js';
import { connectEvents } from './net.js';
import { splitIdeas } from './format.js';
import { voiceSupported } from './voice.js';
import { setupSupport } from './support.js';
import { DEMO } from './config.js';
import { setupDemo, offerDownload } from './demo.js';

/* =====================================================================
   AVISOS (toast con acción opcional, p. ej. «Deshacer»)
   ===================================================================== */
const toastEl = $('#app-toast');
const toastMsg = $('#app-toast-msg');
const toastAction = $('#app-toast-action');
let toastTimer = 0;
let toastHandler = null;

function toast(message, { action, onAction, duration } = {}) {
  toastMsg.textContent = message;
  toastHandler = onAction || null;
  toastAction.hidden = !action;
  toastAction.textContent = action || '';
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, duration || (action ? 6000 : 2800));
}
function hideToast() { toastEl.hidden = true; toastHandler = null; }
toastAction.addEventListener('click', () => { const fn = toastHandler; hideToast(); if (fn) fn(); });
on('toast', ({ message }) => toast(message));

/* =====================================================================
   NAVEGACIÓN ENTRE VISTAS
   ===================================================================== */
const VIEWS = ['library', 'editor', 'settings', 'control'];
let view = null;

function showView(name, { focus = false } = {}) {
  if (!VIEWS.includes(name)) name = 'library';
  view = name;
  save('tp.view', name);
  for (const v of VIEWS) $(`#view-${v}`).hidden = v !== name;
  for (const t of $$('.tab')) {
    if (t.dataset.view === name) t.setAttribute('aria-current', 'page');
    else t.removeAttribute('aria-current');
  }
  $('#view-title').textContent = $(`#view-${name}`).dataset.title;
  document.body.dataset.view = name;
  if (name === 'library') renderLibrary();
  if (name === 'settings') schedulePreview();
  if (name === 'control') setupRemote();
  if (focus && name === 'editor') scriptEl.focus();
  window.scrollTo({ top: 0 });
}
for (const t of $$('.tab')) t.addEventListener('click', () => showView(t.dataset.view));

/* =====================================================================
   ESTADO DE GUARDADO Y CONEXIÓN
   ===================================================================== */
const STATUS = {
  connecting: ['Conectando…', 'Buscando el servidor de la PC.'],
  local: ['Guardado aquí', 'En la demo, los guiones se guardan solo en este navegador.'],
  saved: ['Guardado', 'Todos los cambios están guardados en la PC.'],
  saving: ['Guardando…', 'Subiendo cambios a la PC.'],
  offline: ['Sin conexión', 'No se encuentra el servidor. Tus cambios se guardan en este dispositivo y se subirán al reconectar.'],
  error: ['Error al guardar', ''],
};
let lastStatus = library.status();

function renderStatus(st = lastStatus) {
  lastStatus = st;
  const [label, detail] = STATUS[st.state] || STATUS.saved;
  const el = $('#status');
  el.dataset.state = st.state;
  $('#status-text').textContent = st.state === 'offline' && st.pending ? 'Sin conexión · guardado aquí' : label;
  el.title = st.message || detail;
}
on('status', renderStatus);
$('#status').addEventListener('click', () => {
  toast(lastStatus.message || STATUS[lastStatus.state][1]);
  if (!['saved', 'local'].includes(lastStatus.state)) library.sync();
});

/* =====================================================================
   TEMA CLARO / OSCURO
   ===================================================================== */
const THEMES = { auto: ['monitor', 'automático'], light: ['sun', 'claro'], dark: ['moon', 'oscuro'] };
let theme = load('tp.theme', 'auto');

function applyTheme() {
  const root = document.documentElement;
  if (theme === 'auto') delete root.dataset.theme; else root.dataset.theme = theme;
  const [ic, name] = THEMES[theme] || THEMES.auto;
  const btn = $('#btn-theme');
  btn.innerHTML = icon(ic);
  btn.setAttribute('aria-label', `Tema: ${name}. Cambiar`);
  btn.title = `Tema ${name}`;
  requestAnimationFrame(() => {
    $('meta[name="theme-color"]').content = getComputedStyle(document.body).backgroundColor;
  });
}
$('#btn-theme').addEventListener('click', () => {
  theme = { auto: 'light', light: 'dark', dark: 'auto' }[theme] || 'auto';
  save('tp.theme', theme);
  applyTheme();
  toast(`Tema ${THEMES[theme][1]}`);
});

/* =====================================================================
   BIBLIOTECA
   ===================================================================== */
const listEl = $('#lib-list');
const searchEl = $('#lib-search');
let libRaf = 0;

function scheduleLibrary() {
  if (libRaf || view !== 'library') return;
  libRaf = requestAnimationFrame(() => { libRaf = 0; renderLibrary(); });
}

function readingTime(text) {
  return fmtDuration((countWords(text) / estimateWpm()) * 60);
}

function renderLibrary() {
  const all = library.list();
  const q = searchEl.value.trim().toLowerCase();
  const items = q ? all.filter((d) => d.name.toLowerCase().includes(q) || d.text.toLowerCase().includes(q)) : all;
  const cur = library.current();
  $('#lib-empty').hidden = all.length > 0;
  $('#lib-noresults').hidden = !(all.length && !items.length);
  listEl.innerHTML = items.map((d) => {
    const words = countWords(d.text);
    const snippet = d.text.trim().replace(/\s+/g, ' ').slice(0, 140);
    const pos = library.getPosition(d.id);
    return `<li class="lib-item${cur && cur.id === d.id ? ' current' : ''}">
      <button class="lib-open" type="button" data-id="${d.id}">
        <span class="lib-name">${escapeHtml(d.name)}${d.dirty ? ' <span class="badge" title="Aún no se sube a la PC">sin subir</span>' : ''}</span>
        <span class="lib-meta">${words} palabras · ≈${readingTime(d.text)} · ${relTime(d.updated)}${pos ? ` · leído ${Math.round(pos * 100)} %` : ''}</span>
        ${snippet ? `<span class="lib-snippet">${escapeHtml(snippet)}</span>` : ''}
      </button>
      <button class="icon-btn lib-more" type="button" data-more="${d.id}" aria-label="Más acciones para «${escapeHtml(d.name)}»">${icon('more')}</button>
    </li>`;
  }).join('');
}

on('library', () => { scheduleLibrary(); refreshStart(); });
searchEl.addEventListener('input', renderLibrary);

listEl.addEventListener('click', (e) => {
  const open = e.target.closest('[data-id]');
  const more = e.target.closest('[data-more]');
  if (open) {
    library.setCurrent(open.dataset.id);
    showView('editor');
    lead();
  } else if (more) {
    openItemMenu(more.dataset.more);
  }
});

$('#btn-new').addEventListener('click', () => {
  const doc = library.create();
  library.setCurrent(doc.id);
  showView('editor', { focus: true });
  lead();
});

$('#file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = (await importFile(file)).trim();
    if (!text) return toast('El archivo está vacío o no contiene texto.');
    const doc = library.create({ name: fileTitle(file), text });
    library.setCurrent(doc.id);
    showView('editor');
    lead();
    toast(`Importado: ${file.name}`);
  } catch (err) {
    toast(`No se pudo importar «${file.name}». ${err.message}`, { duration: 6000 });
  }
});

/* ---------- Menú de cada guion ---------- */
const itemDialog = $('#item-dialog');
let menuId = null;

function openItemMenu(id) {
  const doc = library.get(id);
  if (!doc) return;
  menuId = id;
  $('#item-title').textContent = doc.name;
  itemDialog.showModal();
}

itemDialog.addEventListener('click', (e) => {
  const b = e.target.closest('[data-item]');
  if (!b) return;
  itemDialog.close();
  const id = menuId;
  if (b.dataset.item === 'rename') openRename(id);
  else if (b.dataset.item === 'duplicate') {
    const copy = library.duplicate(id);
    if (copy) toast(`Creado «${copy.name}»`);
  } else if (b.dataset.item === 'delete') deleteScript(id);
});

function deleteScript(id) {
  const wasCurrent = library.current()?.id === id;
  const snap = library.remove(id);
  if (!snap) return;
  toast(`«${snap.name}» eliminado`, {
    action: 'Deshacer',
    onAction: () => {
      library.restore(snap);
      if (wasCurrent) library.setCurrent(snap.id);
      toast('Guion recuperado');
    },
  });
}

const renameDialog = $('#rename-dialog');
let renameId = null;
function openRename(id) {
  const doc = library.get(id);
  if (!doc) return;
  renameId = id;
  $('#rename-input').value = doc.name;
  renameDialog.showModal();
  $('#rename-input').select();
}
$('#rename-form').addEventListener('submit', () => {
  const name = $('#rename-input').value.trim();
  if (name && renameId) library.update(renameId, { name });
  if (renameId === library.current()?.id) loadCurrent();
});

/* =====================================================================
   EDITOR
   ===================================================================== */
const scriptEl = $('#script');
const nameEl = $('#script-name');
let statsTimer = 0;

function updateStats() {
  const words = countWords(scriptEl.value);
  const wpm = estimateWpm();
  $('#stats').textContent = words
    ? `${words} palabras · ≈${fmtDuration((words / wpm) * 60)} de lectura a ≈${wpm} palabras/min`
    : 'Sin texto todavía';
}

function loadCurrent() {
  const doc = library.current();
  const text = doc ? doc.text : '';
  if (scriptEl.value !== text) {
    const { selectionStart: a, selectionEnd: b } = scriptEl;
    scriptEl.value = text;
    if (document.activeElement === scriptEl) scriptEl.setSelectionRange(Math.min(a, text.length), Math.min(b, text.length));
  }
  if (document.activeElement !== nameEl) nameEl.value = doc ? doc.name : '';
  nameEl.disabled = !doc;
  updateStats();
  refreshStart();
  schedulePreview();
}

// Si no hay guion abierto, escribir crea uno nuevo.
function ensureCurrent() {
  let doc = library.current();
  if (!doc) {
    doc = library.create({ text: scriptEl.value });
    library.setCurrent(doc.id);
  }
  return doc;
}

scriptEl.addEventListener('input', () => {
  const doc = library.current();
  if (doc) library.update(doc.id, { text: scriptEl.value });
  else ensureCurrent();
  const cur = library.current();
  if (cur && cur.autoName && document.activeElement !== nameEl) nameEl.value = cur.name;
  nameEl.disabled = false;
  clearTimeout(statsTimer);
  statsTimer = setTimeout(() => { updateStats(); schedulePreview(); }, 200);
  refreshStart();
});

nameEl.addEventListener('change', () => {
  const doc = ensureCurrent();
  library.update(doc.id, { name: nameEl.value });
  nameEl.value = library.current().name;
});
nameEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); scriptEl.focus(); } });

$('#btn-split').addEventListener('click', () => {
  const doc = library.current();
  if (!doc || !doc.text.trim()) return toast('Primero escribe o pega un guion.');
  const before = doc.text;
  const after = splitIdeas(before);
  if (after === before.trim()) return toast('El guion ya tiene una idea por línea.');
  library.update(doc.id, { text: after });
  loadCurrent();
  toast('Guion dividido en frases cortas', {
    action: 'Deshacer',
    onAction: () => { library.update(doc.id, { text: before }); loadCurrent(); },
  });
});

$('#btn-clear').addEventListener('click', () => {
  const doc = library.current();
  if (!doc || !doc.text) return;
  const before = doc.text;
  library.update(doc.id, { text: '' });
  loadCurrent();
  toast('Texto vaciado', {
    action: 'Deshacer',
    onAction: () => { library.update(doc.id, { text: before }); loadCurrent(); },
  });
});

on('current', () => { loadCurrent(); scheduleLibrary(); });
on('external', (id) => {
  if (id !== library.current()?.id) return;
  loadCurrent();
  if (isActive()) updateText(library.current().text);
  else toast('El guion se actualizó desde otro dispositivo');
});
on('removed-elsewhere', () => { loadCurrent(); toast('El guion abierto se eliminó en otro dispositivo'); });

/* ---------- Conflictos ---------- */
const conflictDialog = $('#conflict-dialog');
let conflict = null;
on('conflict', (c) => {
  conflict = c;
  if (!conflictDialog.open) conflictDialog.showModal();
});
conflictDialog.addEventListener('cancel', (e) => e.preventDefault()); // hay que elegir
conflictDialog.addEventListener('click', (e) => {
  const b = e.target.closest('[data-choice]');
  if (!b || !conflict) return;
  library.resolveConflict(conflict.id, b.dataset.choice, conflict.server);
  conflict = null;
  conflictDialog.close();
  loadCurrent();
  toast({ both: 'Se guardaron las dos versiones', server: 'Se cargó la otra versión', mine: 'Se conservó tu versión' }[b.dataset.choice]);
});

/* =====================================================================
   LEER
   ===================================================================== */
const startBtn = $('#btn-start');
const resumeBtn = $('#btn-resume');

function refreshStart() {
  const doc = library.current();
  const ready = !!(doc && doc.text.trim());
  startBtn.setAttribute('aria-disabled', String(!ready));
  startBtn.title = ready ? `Leer «${doc.name}» (Ctrl+Enter)` : 'Escribe o importa un guion para empezar';
  const pos = ready ? library.getPosition(doc.id) : 0;
  resumeBtn.hidden = !pos;
  if (pos) resumeBtn.textContent = `Continuar desde ${Math.round(pos * 100)} %`;
  $('#start-label').textContent = pos ? 'Desde el inicio' : 'Leer';
}

// followRatio: la lectura la empezó otro dispositivo y se entra en su misma posición.
function start(fromSaved = false, followRatio = null) {
  const following = followRatio !== null;
  if (isActive() && !following) return;
  const doc = library.current();
  if (!doc || !doc.text.trim()) {
    if (following) return;
    toast('Primero escribe o importa un guion.');
    showView(library.list().length ? 'editor' : 'library', { focus: true });
    return;
  }
  if (!following) takeLead();
  enterPrompter({
    text: doc.text,
    name: doc.name,
    startRatio: following ? followRatio : fromSaved ? library.getPosition(doc.id) : 0,
    onExit: (ratio) => {
      library.setPosition(doc.id, ratio);
      syncSettingsUI();
      refreshStart();
      scheduleLibrary();
      if (needPin) location.reload();
      if (DEMO) offerDownload(toast);
    },
  });
}
startBtn.addEventListener('click', () => start(false));
resumeBtn.addEventListener('click', () => start(true));

/* =====================================================================
   SEGUIR A OTRO DISPOSITIVO
   ===================================================================== */
// Este dispositivo pasa a liderar: los demás abren el mismo guion y leen a la par.
function lead() {
  takeLead();
  postState();
}

on('server', (m) => {
  if (m.type !== 'state' || !m.lead || m.id === CLIENT_ID || !settings.follow) return;
  if (!acceptLead(m)) return;
  let changed = false;
  if (m.script && library.current()?.id !== m.script) {
    if (!library.get(m.script)) return; // ese guion aún no llega aquí; el próximo latido lo reintenta
    library.setCurrent(m.script);
    if (view === 'library') showView('editor');
    changed = true;
  }
  if (m.active) {
    if (!isActive() || changed) start(false, Number(m.progress) || 0);
  } else if (isActive()) {
    exitPrompter();
  }
  followState(m);
});

// El PIN cambió: al recargar, el servidor lo vuelve a pedir. Nunca se corta una lectura en curso.
let needPin = false;
on('auth', () => {
  if (needPin) return;
  needPin = true;
  if (!isActive()) location.reload();
});

/* =====================================================================
   AJUSTES
   ===================================================================== */
function formatSetting(key, v) {
  if (key === 'margin' || key === 'guidePos') return `${v} %`;
  if (key === 'countdown') return `${v} s`;
  if (key === 'columnWidth') return v ? `${Math.max(12, v)}` : 'Sin límite';
  if (key === 'focus') return v ? `${v} %` : 'No';
  if (key === 'cuePause' || key === 'paraPause') return v ? `${v} s` : 'No';
  if (key === 'lineHeight') return Number(v).toFixed(2);
  return `${v}`;
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((x) => {
    x /= 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function syncSettingsUI() {
  for (const el of $$('[data-setting]')) {
    const key = el.dataset.setting;
    const v = settings[key];
    if (el.classList.contains('seg')) {
      for (const b of $$('button', el)) {
        const on = b.dataset.value === v;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(on));
        b.tabIndex = on ? 0 : -1;
      }
    } else if (el.type === 'checkbox') {
      el.checked = !!v;
    } else {
      el.value = v;
    }
    const out = $(`output[data-for="${key}"]`);
    if (out) out.textContent = formatSetting(key, v);
  }
  $('#speed-wpm').textContent = `≈${estimateWpm()} palabras/min`;
  $('#countdown-row').hidden = !settings.countdownOn;
  $('#guidepos-row').hidden = !settings.guide;
  const voice = settings.scrollMode === 'voice';
  $('#speed-row').hidden = voice && !settings.keyPoints;
  $('#cuepause-row').hidden = $('#parapause-row').hidden = voice && !settings.keyPoints; // con la voz, pausas tú
  const note = $('#voice-note');
  note.hidden = !voice;
  if (voice) {
    note.textContent = !voiceSupported()
      ? 'Este navegador no tiene reconocimiento de voz: usa Chrome. Mientras tanto, el texto avanza a velocidad fija.'
      : settings.keyPoints
        ? 'Con «Solo puntos clave» el texto avanza a velocidad fija (no hay palabras exactas que seguir).'
        : !window.isSecureContext
          ? `El micrófono solo funciona por https o en esta PC (localhost). En el teléfono, abre chrome://flags/#unsafely-treat-insecure-origin-as-secure, agrega ${location.origin} y actívalo. Necesita internet (Chrome reconoce la voz con Google).`
          : 'Chrome pedirá permiso para usar el micrófono. Necesita internet (Chrome reconoce la voz con Google).';
  }
  let low = false;
  try { low = contrast(settings.textColor, settings.bgColor) < 3; } catch { /* color inválido */ }
  $('#contrast-warn').hidden = !low;
}

const lookOf = () => Object.fromEntries(LOOK.map((k) => [k, settings[k]]));
let sentLook = JSON.stringify(lookOf());

function settingsChanged() {
  saveSettings();
  syncSettingsUI();
  schedulePreview();
  updateStats();
  scheduleLibrary();
  shareLook();
}

// Colores y tipografía se comparten con los demás dispositivos (p. ej. el preajuste «Alto contraste»).
function shareLook() {
  const look = JSON.stringify(lookOf());
  if (look === sentLook) return;
  sentLook = look;
  sendJSON('POST', '/api/cmd', { action: 'look', value: { ...lookOf(), from: CLIENT_ID } }).catch(() => {});
}

on('server', (m) => {
  const v = m.type === 'cmd' && m.action === 'look' && m.value;
  if (!v || v.from === CLIENT_ID || !settings.follow) return;
  for (const k of LOOK) {
    const val = v[k];
    const el = $(`[data-setting="${k}"]`);
    if (typeof val !== typeof DEFAULTS[k] || !el) continue;
    if (typeof val === 'number') {
      if (Number.isFinite(val)) settings[k] = Math.min(Number(el.max), Math.max(Number(el.min), val));
    } else if (typeof val === 'string') {
      // Solo valores que este dispositivo ofrece: un color, o una de las opciones del control.
      const ok = el.type === 'color' ? /^#[0-9a-f]{6}$/i.test(val) : $$('option, button', el).some((o) => (o.value || o.dataset.value) === val);
      if (ok) settings[k] = val;
    } else {
      settings[k] = val;
    }
  }
  sentLook = JSON.stringify(lookOf());
  saveSettings();
  syncSettingsUI();
  schedulePreview();
  updateStats();
  refreshStyles();
});

for (const el of $$('[data-setting]')) {
  const key = el.dataset.setting;
  if (el.classList.contains('seg')) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      settings[key] = b.dataset.value;
      settingsChanged();
    });
    // Flechas para moverse entre opciones, como un grupo de radio.
    el.addEventListener('keydown', (e) => {
      const btns = $$('button', el);
      const i = btns.indexOf(document.activeElement);
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (i < 0 || !d) return;
      e.preventDefault();
      const next = btns[(i + d + btns.length) % btns.length];
      next.focus();
      next.click();
    });
  } else {
    el.addEventListener('input', () => {
      settings[key] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? parseFloat(el.value) : el.value;
      settingsChanged();
    });
  }
}
on('settings', () => { syncSettingsUI(); shareLook(); }); // cambios hechos durante la lectura (p. ej. espejo)

function applyValues(values, label) {
  const before = { ...settings };
  Object.assign(settings, values);
  settingsChanged();
  toast(label, {
    action: 'Deshacer',
    onAction: () => { Object.assign(settings, before); settingsChanged(); },
  });
}

$('#presets').innerHTML = PRESETS.map((p) =>
  `<button class="chip-btn" type="button" data-preset="${p.id}">${escapeHtml(p.name)}</button>`).join('');
$('#presets').addEventListener('click', (e) => {
  const b = e.target.closest('[data-preset]');
  const p = b && PRESETS.find((x) => x.id === b.dataset.preset);
  if (p) applyValues(p.values, `Preajuste «${p.name}» aplicado`);
});

for (const b of $$('[data-reset]')) {
  b.addEventListener('click', () => {
    const values = Object.fromEntries(GROUPS[b.dataset.reset].map((k) => [k, DEFAULTS[k]]));
    applyValues(values, 'Valores restaurados');
  });
}

if (!window.isSecureContext) {
  $('#secure-note').hidden = false;
  $('#origin-hint').textContent = location.origin;
}

/* =====================================================================
   CONTROL REMOTO Y BOTONES
   ===================================================================== */
let remoteReady = false;

async function setupRemote() {
  if (DEMO || remoteReady) return;
  remoteReady = true;
  let host = location.host;
  let pin = '';
  try {
    const info = await request('/api/info', {}, 4000);
    pin = info.pin;
    $('#pin').textContent = pin;
    $('#btn-pin').hidden = !info.local;
    $('#pin-row').hidden = false;
    if (/^(localhost|127\.)/.test(location.hostname) && info.ips[0]) host = `${info.ips[0]}:${info.port}`;
  } catch { remoteReady = false; /* usa location.host; se reintenta al volver a esta sección */ }
  const appUrl = `${location.protocol}//${host}/`;
  const remoteUrl = `${appUrl}remote`;
  for (const [sel, url] of [['#app-link', appUrl], ['#remote-url', remoteUrl]]) {
    $(sel).href = url;
    $(sel).textContent = url;
  }
  const hash = pin ? `#pin=${pin}` : ''; // solo en el QR: la dirección escrita no lo muestra
  renderQR($('#qr-app'), appUrl + hash);
  renderQR($('#qr'), remoteUrl + hash);
}

$('#btn-pin').addEventListener('click', async () => {
  if (!confirm('¿Crear un PIN nuevo? Todos los demás dispositivos tendrán que volver a conectarse.')) return;
  try {
    await sendJSON('POST', '/api/pin', {});
    remoteReady = false;
    await setupRemote();
    toast('PIN nuevo creado');
  } catch (err) {
    toast(`No se pudo cambiar el PIN. ${err.message}`, { duration: 6000 });
  }
});

function renderQR(box, url) {
  box.innerHTML = '';
  const draw = () => {
    try { new window.QRCode(box, { text: url, width: 200, height: 200, colorDark: '#000000', colorLight: '#ffffff' }); }
    catch { box.hidden = true; }
  };
  if (window.QRCode) draw(); else box.hidden = true; // sin el QR queda la dirección escrita
}

$('#btn-copy-app').addEventListener('click', async () => {
  toast(await copyText($('#app-link').href) ? 'Dirección copiada' : 'No se pudo copiar; mantén pulsada la dirección para copiarla.');
});

$('#btn-connect').addEventListener('click', () => {
  showView('control');
  $('#card-connect').scrollIntoView({ block: 'start' });
});

$('#btn-copy-remote').addEventListener('click', async () => {
  toast(await copyText($('#remote-url').href) ? 'Dirección copiada' : 'No se pudo copiar; mantén pulsada la dirección para copiarla.');
});

renderKeymap();
$('#btn-keys-reset').addEventListener('click', () => { resetKeys(); toast('Botones restaurados'); });

/* =====================================================================
   AYUDA E INTRODUCCIÓN
   ===================================================================== */
const helpDialog = $('#help-dialog');

function openHelp() {
  const rows = Object.entries(ACTIONS).map(([a, label]) => {
    const keys = keysFor(a);
    return `<tr><td>${escapeHtml(label)}</td><td>${keys.length ? keys.map((k) => `<kbd>${escapeHtml(k)}</kbd>`).join(' ') : '<span class="muted">—</span>'}</td></tr>`;
  });
  rows.unshift(
    '<tr><th colspan="2">En el editor</th></tr>',
    '<tr><td>Empezar a leer</td><td><kbd>Ctrl</kbd> + <kbd>Enter</kbd></td></tr>',
    '<tr><td>Abrir esta ayuda</td><td><kbd>?</kbd></td></tr>',
    '<tr><th colspan="2">Durante la lectura</th></tr>',
  );
  $('#help-keys').innerHTML = rows.join('');
  if (!helpDialog.open) helpDialog.showModal();
}
$('#btn-help').addEventListener('click', openHelp);

const tourDialog = $('#tour-dialog');
let tourStep = 0;
function showTourStep(n) {
  tourStep = n;
  $$('.tour-step').forEach((s, i) => { s.hidden = i !== n; });
  $$('.tour-dots span').forEach((d, i) => d.classList.toggle('on', i === n));
  $('#tour-next').textContent = n === 2 ? 'Empezar' : 'Siguiente';
}
function openTour() { showTourStep(0); tourDialog.showModal(); }
$('#tour-next').addEventListener('click', () => (tourStep < 2 ? showTourStep(tourStep + 1) : tourDialog.close()));
$('#tour-skip').addEventListener('click', () => tourDialog.close());
tourDialog.addEventListener('close', () => save('tp.onboarded', true));
$('#help-tour').addEventListener('click', () => { helpDialog.close(); openTour(); });

on('shortcut', (name) => {
  if (name === 'start') start(false);
  else if (name === 'help') openHelp();
});

// Botones genéricos de cierre y cierre al tocar fuera del diálogo.
for (const d of $$('dialog')) {
  d.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) d.close();
    else if (e.target === d && d.id !== 'conflict-dialog') {
      const r = d.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) d.close();
    }
  });
}

/* =====================================================================
   INICIO
   ===================================================================== */
if (location.hash.startsWith('#pin=')) history.replaceState(null, '', location.pathname); // QR en un dispositivo ya conectado
applyTheme();
setupSupport();
setupDemo();
syncSettingsUI();
library.init();
loadCurrent();
initPreview(() => scriptEl.value);
renderStatus(library.status());
showView(load('tp.view', null) || (library.list().length ? 'editor' : 'library'));
connectEvents();
if (!load('tp.onboarded', false)) openTour();
