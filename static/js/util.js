import { DEMO } from './config.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const CLIENT_ID = Math.random().toString(36).slice(2, 10);
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- Almacenamiento local ---------- */
export function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
export function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } // sin espacio o sin almacenamiento
}

/* ---------- Eventos entre módulos ---------- */
const listeners = new Map();
export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
}
export function emit(type, data) {
  for (const fn of listeners.get(type) || []) {
    try { fn(data); } catch (err) { console.error(err); }
  }
}

/* ---------- Red ---------- */
// Con tiempo máximo: si el navegador tiene las conexiones ocupadas, avisamos en vez de quedarnos colgados.
export async function request(url, options = {}, timeout = 10000) {
  if (DEMO) throw new Error('En la demo no hay servidor');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error((data && data.error) || `El servidor respondió ${res.status}`);
      err.status = res.status;
      err.data = data;
      if (res.status === 401) emit('auth'); // cambió el PIN: hay que volver a escribirlo
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export function sendJSON(method, url, body, timeout) {
  return request(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, timeout);
}

/* ---------- Texto y formato ---------- */
export function escapeHtml(s) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export const countWords = (text) => (text.match(/\S+/g) || []).length;

export function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  if (sec < 60) return `${sec} s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h) return `${h} h ${m} min`;
  const s = sec % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}

export function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export function relTime(ms) {
  if (!ms) return '';
  const diff = (Date.now() - ms) / 1000;
  if (diff < 45) return 'hace un momento';
  if (diff < 3600) return `hace ${Math.round(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.round(diff / 3600)} h`;
  if (diff < 172800) return 'ayer';
  return new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'short', year: diff > 300 * 86400 ? 'numeric' : undefined });
}

export function icon(name, cls = 'i') {
  return `<svg class="${cls}" aria-hidden="true"><use href="icons.svg#${name}"></use></svg>`;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // http: el portapapeles moderno no está disponible; se usa el método clásico.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* sin soporte */ }
    ta.remove();
    return ok;
  }
}
