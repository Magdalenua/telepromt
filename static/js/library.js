// Biblioteca de guiones: vive en el servidor (compartida entre dispositivos) con una copia
// en este dispositivo para no perder nada si se corta la conexión.
//
// Cada guion local: { id, name, text, created, updated, base, dirty, rev, autoName }
//   base:  versión del servidor de la que parte esta copia (0 = nunca se subió)
//   dirty: tiene cambios que el servidor aún no tiene
import { DEMO } from './config.js';
import { load, save, emit, on, request, sendJSON, CLIENT_ID, newId } from './util.js';

const lib = load('tp.library', {});
const tombstones = new Set(load('tp.deleted', [])); // borrados sin conexión, pendientes de avisar al servidor
const positions = load('tp.positions', {});
let currentId = load('tp.current', null);
let online = false;
let checked = false; // ya se intentó hablar con el servidor al menos una vez
let lastError = '';
let persistTimer = 0;
let retryTimer = 0;
let syncing = null;
const pushTimers = new Map();
const inflight = new Set();

// Una respuesta del servidor puede llegar cuando aquí ya hay algo más nuevo. Cada cambio confirmado
// se numera, y lo que cambió después de pedir la respuesta no se pisa con ella.
let changeSeq = 0;
const changes = new Map();
const touch = (id) => changes.set(id, ++changeSeq);
const changedSince = (id, seq) => inflight.has(id) || (changes.get(id) || 0) > seq;

/* ---------- Consulta ---------- */
export const get = (id) => lib[id] || null;
export const current = () => lib[currentId] || null;
export const list = () => Object.values(lib).sort((a, b) => b.updated - a.updated);

export function setCurrent(id) {
  currentId = lib[id] ? id : null;
  save('tp.current', currentId);
  emit('current', currentId);
}

export function status() {
  if (DEMO) return { state: 'local' };
  if (lastError) return { state: 'error', message: lastError };
  const pending = Object.values(lib).some((d) => d.dirty) || tombstones.size > 0;
  if (!checked) return { state: 'connecting' };
  if (!online) return { state: 'offline', pending };
  if (pending || inflight.size) return { state: 'saving' };
  return { state: 'saved' };
}
const refreshStatus = () => emit('status', status());

/* ---------- Posición de lectura ---------- */
export const getPosition = (id) => positions[id] || 0;
export function setPosition(id, ratio) {
  if (ratio > 0.02 && ratio < 0.98) positions[id] = Math.round(ratio * 1000) / 1000;
  else delete positions[id];
  save('tp.positions', positions);
}

/* ---------- Cambios locales ---------- */
function persist(now = false) {
  clearTimeout(persistTimer);
  const run = () => {
    save('tp.library', lib);
    save('tp.deleted', [...tombstones]);
  };
  if (now) run(); else persistTimer = setTimeout(run, 300);
}

const autoTitle = (text) => {
  const line = (text.split('\n').find((l) => l.trim()) || '').trim().replace(/^#+\s*/, '');
  return line ? (line.length > 60 ? `${line.slice(0, 57)}…` : line) : 'Guion sin título';
};

export function create({ name, text = '' } = {}) {
  const now = Date.now();
  const id = newId();
  lib[id] = {
    id, name: name || autoTitle(text), text, created: now, updated: now,
    base: 0, dirty: true, rev: 1, autoName: !name,
  };
  persist();
  emit('library');
  schedulePush(id, 0);
  return lib[id];
}

export function update(id, patch) {
  const doc = lib[id];
  if (!doc) return;
  if ('name' in patch) {
    doc.name = patch.name.trim().slice(0, 120) || 'Guion sin título';
    doc.autoName = false;
  }
  if ('text' in patch) {
    doc.text = patch.text;
    if (doc.autoName) doc.name = autoTitle(doc.text);
  }
  doc.updated = Date.now();
  doc.dirty = true;
  doc.rev = (doc.rev || 0) + 1;
  persist();
  emit('library');
  schedulePush(id);
  refreshStatus();
}

export function duplicate(id) {
  const doc = lib[id];
  return doc && create({ name: `${doc.name} (copia)`, text: doc.text });
}

// Devuelve una copia para poder deshacer.
export function remove(id) {
  const doc = lib[id];
  if (!doc) return null;
  const snapshot = { ...doc };
  delete lib[id];
  clearTimeout(pushTimers.get(id));
  if (doc.base) {
    tombstones.add(id);
    sendDelete(id);
  }
  if (id === currentId) setCurrent(list()[0]?.id ?? null);
  persist(true);
  emit('library');
  return snapshot;
}

export function restore(snapshot) {
  tombstones.delete(snapshot.id);
  lib[snapshot.id] = { ...snapshot, base: 0, dirty: true, rev: (snapshot.rev || 0) + 1 };
  persist(true);
  emit('library');
  schedulePush(snapshot.id, 0);
}

/* ---------- Sincronización con el servidor ---------- */
function schedulePush(id, delay = 800) {
  if (DEMO) { if (lib[id]) lib[id].dirty = false; return; } // no hay a dónde subirlo
  clearTimeout(pushTimers.get(id));
  pushTimers.set(id, setTimeout(() => push(id), delay));
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = 0; sync(); }, 5000);
}

function wentOffline() {
  online = false;
  refreshStatus();
  scheduleRetry();
}

async function push(id) {
  const doc = lib[id];
  if (!doc || !doc.dirty || doc.conflict) return;
  if (inflight.has(id)) return schedulePush(id, 400);
  inflight.add(id);
  const rev = doc.rev;
  refreshStatus();
  try {
    const res = await sendJSON('PUT', `/api/scripts/${encodeURIComponent(id)}`, {
      name: doc.name, text: doc.text, base: doc.base || null, created: doc.created, from: CLIENT_ID,
    }, 20000);
    touch(id);
    online = true;
    checked = true;
    lastError = '';
    const d = lib[id];
    if (d) {
      d.base = res.updated;
      d.created = res.created;
      if (d.rev === rev) { d.dirty = false; d.updated = res.updated; }
      persist();
    } else {
      tombstones.add(id); // se borró aquí mientras se subía
      sendDelete(id);
    }
  } catch (err) {
    if (err.status === 409 && err.data && err.data.script) {
      online = true;
      handleConflict(id, err.data.script);
    } else if (err.status) {
      lastError = err.message;
      scheduleRetry();
    } else {
      wentOffline();
    }
  } finally {
    inflight.delete(id);
    refreshStatus();
  }
}

async function sendDelete(id) {
  try {
    await request(`/api/scripts/${encodeURIComponent(id)}?from=${CLIENT_ID}`, { method: 'DELETE' }, 15000);
    touch(id);
    tombstones.delete(id);
    persist();
  } catch {
    wentOffline();
  }
  refreshStatus();
}

const fromServer = (s) => ({ ...s, base: s.updated, dirty: false, rev: 0, autoName: false });

// Une una versión del servidor con la copia local.
function merge(s) {
  if (tombstones.has(s.id)) return;
  const local = lib[s.id];
  if (!local) {
    lib[s.id] = fromServer(s);
  } else if (!local.dirty) {
    if (local.base === s.updated) return;
    lib[s.id] = { ...fromServer(s), autoName: local.autoName };
    if (s.id === currentId) emit('external', s.id);
  } else if (local.base !== s.updated && !local.conflict) {
    handleConflict(s.id, s);
  }
}

function handleConflict(id, server) {
  const local = lib[id];
  if (!local) return;
  if (id === currentId) {
    local.conflict = true;
    emit('conflict', { id, server });
  } else {
    keepBoth(id, server);
  }
}

function keepBoth(id, server) {
  const local = lib[id];
  const copy = create({ name: `${local.name} (copia de este dispositivo)`, text: local.text });
  lib[id] = fromServer(server);
  persist();
  emit('library');
  return copy;
}

// choice: 'server' (usar la versión nueva), 'mine' (sobrescribir con la mía) o 'both'.
export function resolveConflict(id, choice, server) {
  const local = lib[id];
  if (!local) return;
  delete local.conflict;
  if (choice === 'server') {
    lib[id] = fromServer(server);
    emit('external', id);
  } else if (choice === 'mine') {
    local.base = server.updated;
    schedulePush(id, 0);
  } else {
    keepBoth(id, server);
    emit('external', id);
  }
  persist();
  emit('library');
  refreshStatus();
}

export function sync() {
  if (DEMO) return Promise.resolve();
  syncing ||= doSync().finally(() => { syncing = null; });
  return syncing;
}

async function doSync() {
  const since = changeSeq;
  let data;
  try {
    data = await request('/api/scripts', {}, 20000);
  } catch (err) {
    checked = true;
    if (err.status) lastError = err.message;
    return wentOffline();
  }
  online = true;
  checked = true;
  lastError = '';
  const remote = new Set();
  for (const s of data.scripts || []) {
    remote.add(s.id);
    if (tombstones.has(s.id)) sendDelete(s.id);
    else if (!changedSince(s.id, since)) merge(s);
  }
  for (const id of [...tombstones]) if (!remote.has(id)) tombstones.delete(id);
  for (const [id, doc] of Object.entries(lib)) {
    if (remote.has(id) || changedSince(id, since)) continue;
    if (doc.base && !doc.dirty) dropDeleted(id); // se eliminó en otro dispositivo
    else doc.dirty = true; // creado o editado sin conexión: se sube ahora
  }
  persist();
  if (!lib[currentId] && list().length) setCurrent(list()[0].id); // dispositivo nuevo: abre el más reciente
  emit('library');
  for (const doc of Object.values(lib)) if (doc.dirty && !doc.conflict) push(doc.id);
  refreshStatus();
}

function dropDeleted(id) {
  delete lib[id];
  if (id === currentId) {
    setCurrent(list()[0]?.id ?? null);
    emit('removed-elsewhere');
  }
}

async function fetchOne(id) {
  try {
    let since;
    let doc;
    do {
      since = changeSeq;
      doc = await request(`/api/scripts/${encodeURIComponent(id)}`, {}, 15000);
      if (inflight.has(id)) return; // se está subiendo: si hay conflicto, lo avisa esa subida
    } while (changedSince(id, since));
    merge(doc);
    touch(id);
    persist();
    emit('library');
  } catch { /* la próxima sincronización lo resuelve */ }
}

on('server', (m) => {
  if (m.type !== 'library' || m.from === CLIENT_ID) return;
  const local = lib[m.id];
  if (m.action === 'delete') {
    touch(m.id);
    if (local && !local.dirty) { dropDeleted(m.id); persist(); emit('library'); }
  } else if (m.action === 'put' && !(local && local.base === m.updated)) {
    fetchOne(m.id);
  }
});
on('conn', (isUp) => { if (isUp) sync(); });

/* ---------- Inicio ---------- */
export function init() {
  for (const doc of Object.values(lib)) delete doc.conflict; // la próxima sincronización lo vuelve a detectar
  if (!Object.keys(lib).length) {
    const old = load('tp.script', ''); // versión anterior: un solo texto
    if (old && old.trim()) setCurrent(create({ text: old }).id);
  }
  if (!lib[currentId]) setCurrent(list()[0]?.id ?? null);
  addEventListener('pagehide', () => persist(true));
  refreshStatus();
  sync();
}
