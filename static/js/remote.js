// Página del control remoto.
'use strict';
if (location.hash.startsWith('#pin=')) history.replaceState(null, '', location.pathname); // QR en un dispositivo ya conectado
const $ = (s) => document.querySelector(s);
const STALE_MS = 7000; // sin noticias del teleprompter en este tiempo = desconectado

function send(action, value) {
  fetch('/api/cmd', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, value }),
  }).catch(() => {});
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-action]');
  if (!b) return;
  send(b.dataset.action);
  b.blur();
  if (navigator.vibrate) navigator.vibrate(15);
});

// Botones físicos (teclado / control selfie) en este teléfono: usa el mismo mapeo que la app.
let keymap;
try { keymap = JSON.parse(localStorage.getItem('tp.keys')); } catch { /* sin almacenamiento */ }
keymap = keymap || { ' ': 'toggle', Enter: 'toggle', MediaPlayPause: 'toggle', AudioVolumeUp: 'toggle',
  AudioVolumeDown: 'back', PageDown: 'toggle', PageUp: 'back', ArrowUp: 'back', ArrowDown: 'forward',
  ArrowRight: 'speedUp', ArrowLeft: 'speedDown', '+': 'fontUp', '-': 'fontDown', Home: 'restart' };
document.addEventListener('keydown', (e) => {
  const id = e.key && e.key !== 'Unidentified' ? e.key : `code:${e.code}`;
  const action = keymap[id];
  if (!action) return;
  e.preventDefault();
  if (!e.repeat) send(action);
});

function fmt(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function setConn(state, text) {
  $('#status').dataset.state = state;
  $('#conn').textContent = text;
}

let events = null;
function connect() {
  if (events || document.hidden) return;
  events = new EventSource('/api/events');
  events.onopen = () => { setConn('saved', 'Conectado'); send('status'); };
  events.onerror = () => {
    setConn('offline', 'Reconectando…');
    if (!events || events.readyState !== EventSource.CLOSED) return; // el navegador reintenta solo
    events = null;
    setTimeout(connect, 3000);
    // Rechazado por el servidor: si cambió el PIN, al recargar se vuelve a pedir.
    fetch('/api/info').then((r) => { if (r.status === 401) location.reload(); }).catch(() => {});
  };
  events.onmessage = onMessage;
}
// Cerrar en segundo plano para no agotar las conexiones del navegador (máx. 6 por servidor).
document.addEventListener('visibilitychange', () => {
  if (document.hidden && events) { events.close(); events = null; } else connect();
});
connect();

// Puede haber varias pestañas del teleprompter: se muestra la que está leyendo, o la más reciente.
const prompters = new Map();

function onMessage(e) {
  let m;
  try { m = JSON.parse(e.data); } catch { return; }
  if (!m || m.type !== 'state') return;
  prompters.set(m.id || 'x', { ...m, t: Date.now() });
  render();
}

function pick() {
  const now = Date.now();
  let best = null;
  for (const [id, p] of prompters) {
    if (now - p.t > STALE_MS) { prompters.delete(id); continue; }
    if (!best || (p.active && !best.active) || (p.active === best.active && p.t > best.t)) best = p;
  }
  return best;
}

function render() {
  const m = pick();
  $('#remote').classList.toggle('disabled', !m || !m.active);
  if (!m) {
    $('#title').textContent = 'Ningún teleprompter abierto';
    $('#st').textContent = 'Abre la app en el otro dispositivo';
    $('#remaining').textContent = '';
    $('#bar').style.transform = 'scaleX(0)';
    return;
  }
  $('#title').textContent = m.active ? (m.name || 'Guion') : 'Teleprompter en el editor';
  $('#st').textContent = !m.active ? 'Pulsa «Leer» en el otro dispositivo' : m.playing ? 'Reproduciendo' : 'En pausa';
  $('#play use').setAttribute('href', `icons.svg#${m.playing ? 'pause' : 'play'}`);
  $('#play-label').textContent = m.playing ? 'Pausa' : 'Leer';
  $('#speed').textContent = m.speed ?? '–';
  $('#wpm').textContent = m.wpm ? `≈${m.wpm} ppm` : '';
  $('#font').textContent = m.fontSize ?? '–';
  $('#remaining').textContent = m.active ? `${Math.round((m.progress || 0) * 100)} % · quedan ${fmt(m.remaining)}` : '';
  $('#bar').style.transform = `scaleX(${m.progress || 0})`;
}
render();
setInterval(render, 2000);
