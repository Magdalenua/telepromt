// Canal en tiempo real con el servidor (Server-Sent Events).
import { emit } from './util.js';
import { DEMO } from './config.js';

let events = null;
let online = false;

export const isOnline = () => online;

function setOnline(value) {
  if (value === online) return;
  online = value;
  emit('conn', value);
}

// Solo mientras la pestaña está visible: Chrome permite 6 conexiones por servidor y cada
// pestaña abierta en segundo plano ocuparía una para siempre.
export function connectEvents() {
  if (DEMO || events || document.hidden) return;
  events = new EventSource('/api/events');
  events.onopen = () => setOnline(true);
  events.onerror = () => {
    setOnline(false);
    // Si se corta, el navegador reintenta solo; si el servidor lo rechaza, no: se reintenta aquí.
    if (events && events.readyState === EventSource.CLOSED) { events = null; setTimeout(connectEvents, 3000); }
  };
  events.onmessage = (e) => {
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (msg && typeof msg === 'object') emit('server', msg);
  };
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (events) { events.close(); events = null; }
  } else {
    connectEvents();
  }
});
