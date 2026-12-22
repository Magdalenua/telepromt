// Pantalla de lectura: desplazamiento, gestos, pantalla encendida y estado para el control remoto.
import { $, clamp, fmtClock, countWords, sendJSON, CLIENT_ID, emit, on } from './util.js';
import { settings, saveSettings, pxPerSec, linePx, columnChars } from './state.js';
import { current } from './library.js';
import { scriptToHtml, keyPoints } from './format.js';
import { VoiceTracker, voiceSupported } from './voice.js';

const el = {
  prompter: $('#prompter'),
  rotator: $('#rotator'),
  viewport: $('#viewport'),
  mirror: $('#mirror'),
  overlays: $('#overlays'),
  scroller: $('#scroller'),
  text: $('#text'),
  guide: $('#guide'),
  countdown: $('#countdown'),
  toast: $('#toast'),
  mic: $('#mic'),
  hud: $('#hud'),
  progressBar: $('#progress-bar'),
  playIcon: $('#hud-play use'),
  playLabel: $('#hud-play .lbl'),
  speed: $('#hud-speed'),
  wpm: $('#hud-wpm'),
  font: $('#hud-font'),
  time: $('#hud-time'),
  title: $('#hud-title'),
};

const P = {
  active: false, playing: false, counting: false,
  pos: 0, max: 0, vh: 0, last: 0, raf: 0, cdTimer: 0,
  rotated: false, lastPost: 0, words: 0, wordsPerPx: 0, countLeft: 0,
  name: '', onExit: null,
  raw: '', rendered: '',     // texto del guion y con qué modo se dibujó
  stops: [],                 // pausas marcadas en el guion: { y (px), s (segundos) }
  holdUntil: 0, rampStart: 0,
  wordSpans: null, wordTops: null, said: 0, voice: null, voiceOff: false,
};

const RAMP_MS = 700; // al arrancar (o tras una pausa) la velocidad sube de a poco, como al hablar

export const isActive = () => P.active;

/* ---------- Seguir a otro dispositivo ---------- */
// El dispositivo donde se tocó algo por última vez «lidera»: los demás abren el mismo guion
// y leen a la par. Las posiciones se comparten como proporción del guion (0 a 1), porque cada
// pantalla tiene su propio tamaño de letra y ancho.
const LEADER_TIMEOUT = 5000; // sin noticias del líder mientras se lee: este dispositivo sigue por su cuenta
let leading = false;
let F = null; // último estado recibido del líder: { progress, rate, t }

export function takeLead() {
  leading = true;
  F = null;
}

// Un latido de otro líder no le quita el mando a quien ya lidera; una acción sí.
export function acceptLead(m) {
  if (leading && m.beat) return false;
  leading = false;
  return true;
}

export function followState(m) {
  if (!P.active) return;
  F = { progress: clamp(Number(m.progress) || 0, 0, 1), rate: Math.max(0, Number(m.rate) || 0), t: performance.now() };
  if (m.counting) {
    if (!P.counting) {
      P.playing = false;
      cancelAnimationFrame(P.raf);
      startCountdown(Math.max(1, Math.round(Number(m.countLeft) || 1)));
    }
  } else if (m.playing) {
    if (!P.playing) { cancelCountdown(); startRunning(); }
  } else if (P.playing || P.counting) {
    pause();
  }
  if (!P.playing) {
    P.pos = F.progress * P.max;
    render();
    updateHud();
  }
}

/* ---------- Estilos compartidos con la vista previa ---------- */
export function styleText(node, s = settings) {
  const cols = columnChars(s);
  Object.assign(node.style, {
    fontSize: `${s.fontSize}px`,
    lineHeight: s.lineHeight,
    fontFamily: s.fontFamily,
    fontWeight: s.bold ? '700' : '400',
    color: s.textColor,
    textAlign: s.align,
    padding: `0 ${s.margin}%`,
    // Columna angosta y centrada: la mirada se mueve poco de lado a lado.
    maxWidth: cols ? `calc(${cols}ch + ${2 * s.margin}%)` : '',
    margin: cols ? '0 auto' : '',
  });
  node.style.setProperty('--em', s.emColor);
}

// Atenúa el texto lejos de la línea de lectura (en coordenadas del texto, antes del espejo).
export function focusMask(node, s, guideY, lh) {
  let mask = '';
  if (s.focus > 0) {
    const dim = `rgba(0,0,0,${(1 - s.focus / 100).toFixed(2)})`;
    const y = (k) => `${Math.round(guideY + k * lh)}px`;
    mask = `linear-gradient(to bottom, ${dim} 0, ${dim} ${y(-1.6)}, #000 ${y(-0.15)}, #000 ${y(2.1)}, ${dim} ${y(4)}, ${dim} 100%)`;
  }
  node.style.maskImage = mask;
  node.style.webkitMaskImage = mask;
}

const useVoice = () => settings.scrollMode === 'voice' && !settings.keyPoints && voiceSupported() && !P.voiceOff;

// Dibuja el guion según el modo (completo o puntos clave; palabras separadas si se sigue la voz).
function renderText(force = false) {
  const voice = useVoice();
  const mode = `${settings.keyPoints ? 'k' : 't'}${voice ? 'v' : ''}`;
  if (!force && mode === P.rendered) return false;
  P.rendered = mode;
  const text = settings.keyPoints ? keyPoints(P.raw) : P.raw;
  el.text.innerHTML = scriptToHtml(text, { words: voice });
  P.words = countWords(text);
  P.wordSpans = voice ? [...el.text.querySelectorAll('.w')] : null;
  P.wordTops = null;
  P.said = 0;
  if (P.voice) { P.voice.stop(); P.voice = null; }
  return true;
}

function applyStyles() {
  const s = settings;
  el.prompter.style.background = s.bgColor;
  document.body.style.background = P.active ? s.bgColor : '';
  el.prompter.classList.toggle('quiet', !!s.quiet);
  if (P.active && renderText() && P.playing) startVoice();
  styleText(el.text, s);
  const t = `scale(${s.mirrorX ? -1 : 1}, ${s.mirrorY ? -1 : 1})`;
  el.mirror.style.transform = t;
  el.overlays.style.transform = t;
  el.guide.style.transform = `scaleX(${s.mirrorX ? -1 : 1})`; // la flecha de la guía también se invierte
  el.hud.classList.toggle('no-labels', !s.hudLabels);
  for (const a of ['mirrorX', 'mirrorY']) el.hud.querySelector(`[data-action="${a}"]`).setAttribute('aria-pressed', String(!!s[a]));
  updateHud();
}

function layout() {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const o = settings.orientation;
  P.rotated = o !== 'auto' && (o === 'landscape') !== (W > H);
  if (P.rotated) {
    // No se pudo bloquear la orientación: giramos el contenido 90° con CSS.
    Object.assign(el.rotator.style, { width: `${H}px`, height: `${W}px`, transform: `translate(${W}px, 0) rotate(90deg)` });
  } else {
    Object.assign(el.rotator.style, { width: '100%', height: '100%', transform: '' });
  }

  const ratio = P.max > 0 ? P.pos / P.max : P.pos;
  P.vh = el.viewport.clientHeight;
  const guideY = Math.round(P.vh * settings.guidePos / 100);
  el.scroller.style.paddingTop = `${guideY}px`;
  el.scroller.style.paddingBottom = `${Math.max(0, P.vh - guideY)}px`;
  P.max = Math.max(0, el.mirror.scrollHeight - el.mirror.clientHeight);
  P.pos = clamp(ratio * P.max, 0, P.max);
  P.wordsPerPx = P.words / Math.max(1, el.text.offsetHeight);

  el.guide.hidden = !settings.guide;
  const lh = linePx();
  el.guide.style.height = `${lh}px`;
  el.guide.style.top = `${settings.mirrorY ? P.vh - guideY - lh : guideY}px`;
  focusMask(el.mirror, settings, guideY, lh);
  measureStops(lh);
  P.wordTops = null; // cambió el tamaño o el ancho: se vuelven a medir las palabras
  render();
  updateHud();
}

// Dónde se detiene el texto: en las notas [pausa] (cuando esa línea ya pasó la guía) y entre párrafos.
function measureStops(lh) {
  P.stops = [];
  for (const n of el.text.querySelectorAll('.cue.pause, .pb')) {
    const para = n.classList.contains('pb');
    const d = n.dataset.s;
    const s = para ? settings.paraPause : d === 'long' ? settings.cuePause * 2 : d ? Number(d) : settings.cuePause;
    if (s > 0) P.stops.push({ y: para ? n.offsetTop : n.offsetTop + lh * 0.5, s: Math.min(s, 15) });
  }
  P.stops.sort((a, b) => a.y - b.y);
  // [pausa] al final de un párrafo: una sola detención (la más larga), no dos seguidas.
  P.stops = P.stops.filter((st, i, all) => {
    const next = all[i + 1];
    if (next && next.y - st.y < lh * 1.6) { next.s = Math.max(next.s, st.s); return false; }
    return true;
  });
}

function relayout() {
  applyStyles();
  layout();
}

function render() {
  el.mirror.scrollTop = Math.floor(P.pos);
  // scrollTop avanza de a píxeles enteros; la fracción restante se aplica con transform para que no dé saltos.
  el.scroller.style.transform = `translateY(${(el.mirror.scrollTop - P.pos).toFixed(2)}px)`;
  el.progressBar.style.transform = `scaleX(${P.max ? P.pos / P.max : 0})`;
}

const wpm = () => Math.round(pxPerSec() * P.wordsPerPx * 60);
const progress = () => (P.max ? P.pos / P.max : 0);
const remaining = () => {
  if (!P.max) return 0;
  return F && F.rate ? (1 - progress()) / F.rate : (P.max - P.pos) / pxPerSec();
};

function updateHud() {
  const playing = P.playing || P.counting;
  el.speed.textContent = settings.speed;
  el.wpm.textContent = P.wordsPerPx ? `≈${wpm()} ppm` : '';
  el.font.textContent = settings.fontSize;
  el.playIcon.setAttribute('href', `icons.svg#${playing ? 'pause' : 'play'}`);
  el.playLabel.textContent = playing ? 'Pausa' : 'Leer';
  el.time.textContent = `${Math.round(progress() * 100)} % · quedan ${fmtClock(remaining())}`;
}

function showHud(show) {
  el.hud.classList.toggle('hide', !show);
  updateHud();
}

let toastTimer;
// Modo discreto: mientras el texto avanza no aparece nada que llame la mirada fuera de la guía.
function toast(msg, force = false) {
  if (!force && settings.quiet && (P.playing || P.counting)) return;
  el.toast.textContent = msg;
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.toast.hidden = true), 1200);
}

/* ---------- Reproducción ---------- */
function frame(t) {
  if (!P.playing) return;
  const dt = Math.min(0.1, (t - P.last) / 1000);
  P.last = t;
  if (F && t - F.t > LEADER_TIMEOUT) takeLead();
  if (F) {
    // Avanza al ritmo del líder y corrige de a poco la diferencia con su posición.
    const want = clamp(F.progress + F.rate * (t - F.t) / 1000, 0, 1) * P.max;
    P.pos += F.rate * P.max * dt;
    const err = want - P.pos;
    P.pos = clamp(P.pos + (Math.abs(err) > P.vh / 2 ? err : err * Math.min(1, dt * 6)), 0, P.max);
  } else if (P.voice) {
    // Sigue la voz: se acerca suave a la línea de la próxima palabra por decir.
    const want = voiceTarget();
    P.pos = clamp(P.pos + (want - P.pos) * Math.min(1, dt * 5), 0, P.max);
  } else if (t < P.holdUntil) {
    // detenido en una [pausa] o entre párrafos
  } else {
    if (P.holdUntil) { P.holdUntil = 0; P.rampStart = t; postState(); }
    const prev = P.pos;
    P.pos += pxPerSec() * dt * Math.min(1, (t - P.rampStart) / RAMP_MS);
    const stop = P.stops.find((st) => st.y > prev && st.y <= P.pos);
    if (stop && stop.y < P.max) {
      P.pos = stop.y;
      P.holdUntil = t + stop.s * 1000;
      postState();
    }
    if (P.pos >= P.max) {
      P.pos = P.max;
      render();
      pause();
      toast('Fin del guion', true);
      return;
    }
  }
  render();
  if (t - P.lastPost > 1000) { P.lastPost = t; postState(true); updateHud(); }
  P.raf = requestAnimationFrame(frame);
}

function play() {
  if (P.playing || P.counting) return;
  if (P.pos >= P.max - 1) P.pos = 0;
  if (settings.countdownOn && P.pos < 1) startCountdown();
  else startRunning();
}

function startCountdown(n = settings.countdown) {
  P.counting = true;
  P.countLeft = n;
  el.countdown.textContent = n;
  el.countdown.hidden = false;
  showHud(false);
  P.cdTimer = setInterval(() => {
    n -= 1;
    P.countLeft = n;
    if (n <= 0) { cancelCountdown(); startRunning(); } else el.countdown.textContent = n;
  }, 1000);
  postState();
}

function cancelCountdown() {
  clearInterval(P.cdTimer);
  P.counting = false;
  el.countdown.hidden = true;
}

function startRunning() {
  P.playing = true;
  P.last = P.rampStart = performance.now();
  P.holdUntil = 0;
  el.prompter.classList.add('playing');
  showHud(false);
  if (!F) startVoice();
  cancelAnimationFrame(P.raf);
  P.raf = requestAnimationFrame(frame);
  postState();
}

function pause() {
  cancelCountdown();
  P.playing = false;
  P.holdUntil = 0;
  el.prompter.classList.remove('playing');
  stopVoice();
  cancelAnimationFrame(P.raf);
  showHud(true);
  postState();
}

/* ---------- Avance por voz ---------- */
function startVoice() {
  if (!useVoice() || !P.wordSpans || !P.wordSpans.length) return;
  if (!P.voice) {
    P.voice = new VoiceTracker(P.wordSpans.map((w) => w.textContent), {
      onIndex: (i) => markSaid(i),
      onListening: (on) => { el.mic.hidden = !on; },
      onError: (err) => {
        P.voiceOff = true; // durante esta lectura se sigue a velocidad fija
        stopVoice();
        P.rendered = '';
        relayout();
        toast(err === 'network' ? 'Sin internet para reconocer la voz: se usa la velocidad fija'
          : err === 'audio-capture' ? 'No se encontró un micrófono: se usa la velocidad fija'
          : 'No se pudo usar el micrófono (revisa el permiso o abre la app por https): se usa la velocidad fija', true);
      },
    });
  }
  P.voice.start(wordAt(P.pos));
  markSaid(P.voice.index);
}

function stopVoice() {
  if (P.voice) P.voice.stop();
  el.mic.hidden = true;
}

function measureWords() {
  if (!P.wordTops && P.wordSpans) P.wordTops = P.wordSpans.map((w) => w.offsetTop);
  return P.wordTops || [];
}

// Primera palabra cuya línea está en la guía (o más abajo).
function wordAt(pos) {
  const tops = measureWords();
  const half = linePx() / 2;
  let lo = 0;
  let hi = tops.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (tops[m] < pos - half) lo = m + 1; else hi = m; }
  return lo;
}

function voiceTarget() {
  const tops = measureWords();
  const i = P.voice.index;
  return i >= tops.length ? P.max : Math.min(P.max, tops[i]);
}

// Lo ya dicho se atenúa: la vista va sola a lo que sigue.
function markSaid(i) {
  if (!P.wordSpans) return;
  const a = Math.min(P.said, i);
  const b = Math.max(P.said, i);
  for (let k = a; k < b && k < P.wordSpans.length; k++) P.wordSpans[k].classList.toggle('said', k < i);
  P.said = i;
}

const toggle = () => (P.playing || P.counting ? pause() : play());

function seekBy(px) {
  P.pos = clamp(P.pos + px, 0, P.max);
  P.holdUntil = 0;
  if (P.voice && P.voice.on) { P.voice.setIndex(wordAt(P.pos)); markSaid(P.voice.index); }
  render();
  updateHud();
}

// Avanza o retrocede una línea exacta y la deja alineada con la guía de lectura.
function stepLine(dir) {
  const lh = linePx();
  const line = P.pos / lh;
  const target = dir > 0 ? Math.floor(line + 0.05) + 1 : Math.ceil(line - 0.05) - 1;
  seekBy(target * lh - P.pos);
}

function toggleMirror(axis) {
  const key = axis === 'y' ? 'mirrorY' : 'mirrorX';
  settings[key] = !settings[key];
  saveSettings();
  relayout();
  toast(`Espejo ${axis === 'y' ? 'vertical' : 'horizontal'}: ${settings[key] ? 'sí' : 'no'}`);
  emit('settings');
}

function setFont(size, persist = true) {
  settings.fontSize = clamp(Math.round(size), 16, 180);
  if (persist) saveSettings();
  relayout();
}

// local: la acción se hizo en este dispositivo (y no llegó del control remoto), así que pasa a liderar.
export function doAction(action, value, local = true) {
  if (!P.active) return;
  if (local) takeLead();
  switch (action) {
    case 'toggle': toggle(); break;
    case 'play': play(); break;
    case 'pause': pause(); break;
    case 'back': stepLine(-1); break;
    case 'forward': stepLine(1); break;
    case 'restart': pause(); P.pos = 0; render(); updateHud(); toast('Inicio'); break;
    case 'speedUp': case 'speedDown': case 'setSpeed': {
      const v = action === 'setSpeed' ? Number(value) : settings.speed + (action === 'speedUp' ? 0.5 : -0.5);
      if (!Number.isFinite(v)) return;
      settings.speed = clamp(Math.round(v * 2) / 2, 0.5, 20);
      saveSettings(); updateHud(); toast(`Velocidad ${settings.speed} · ≈${wpm()} ppm`);
      break;
    }
    case 'fontUp': setFont(settings.fontSize + 4); toast(`Letra ${settings.fontSize}px`); break;
    case 'fontDown': setFont(settings.fontSize - 4); toast(`Letra ${settings.fontSize}px`); break;
    case 'setFont': if (Number.isFinite(Number(value))) setFont(Number(value)); break;
    case 'mirror': case 'mirrorX': toggleMirror('x'); break; // «mirror»: nombre anterior
    case 'mirrorY': toggleMirror('y'); break;
    case 'exit': exitPrompter(); return;
    case 'status': break;
    default: return;
  }
  if (local) emit('settings'); // letra, velocidad o espejo: se comparten con los demás dispositivos
  postState();
}

/* ---------- Entrar / salir ---------- */
export async function enterPrompter({ text, name = '', startRatio = 0, onExit = null }) {
  const swap = P.active; // ya estaba leyendo y el líder abrió otro guion: solo se cambia el texto
  if (swap) {
    pause();
    if (P.onExit) P.onExit(progress());
  }
  if (document.activeElement) document.activeElement.blur(); // que Enter/Espacio no «pulsen» botones ocultos
  P.active = true;
  P.name = name;
  P.onExit = onExit;
  P.raw = text;
  P.voiceOff = false;
  renderText(true);
  P.pos = clamp(startRatio, 0, 1); // layout() lo convierte de proporción a píxeles
  P.max = 0;
  el.title.textContent = name;
  el.prompter.hidden = false;
  document.body.classList.add('prompting');
  relayout();
  postState(); // antes de esperar a la pantalla completa, para que los otros dispositivos entren a la vez
  if (!swap) {
    history.pushState({ prompter: true }, '');
    await goFullscreen();
    if (!P.active) return; // se salió mientras se esperaba
  }
  relayout();
  keepAwake();
  showHud(!(P.playing || P.counting));
  postState();
  if (P.needFullscreen) toast('Toca para pantalla completa', true);
  else if (settings.scrollMode === 'voice' && !voiceSupported()) toast('Este navegador no reconoce la voz: se usa la velocidad fija', true);
  else if (settings.scrollMode === 'voice' && settings.keyPoints) toast('En «puntos clave» el texto avanza a velocidad fija', true);
}

// El navegador solo deja entrar en pantalla completa tras un toque en este dispositivo. Si la lectura
// la inició otro, queda pendiente y el primer toque en la pantalla la activa (ver endPointer).
async function goFullscreen() {
  P.needFullscreen = false;
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { P.needFullscreen = true; }
  }
  if (settings.orientation !== 'auto') {
    try { await screen.orientation.lock(settings.orientation); } catch { /* se gira con CSS */ }
  }
}

// Los colores o la tipografía cambiaron desde otro dispositivo.
export function refreshStyles() {
  if (P.active) relayout();
}

export function exitPrompter(fromHistory = false) {
  if (!P.active) return;
  pause();
  const ratio = progress();
  P.active = false;
  P.needFullscreen = false;
  if (P.voice) { P.voice.stop(); P.voice = null; }
  el.prompter.hidden = true;
  document.body.classList.remove('prompting');
  document.body.style.background = '';
  try { screen.orientation.unlock(); } catch { /* no soportado */ }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  releaseWake();
  postState();
  if (!fromHistory && history.state && history.state.prompter) history.back();
  if (P.onExit) P.onExit(ratio);
}

// El texto del guion que se está leyendo cambió en otro dispositivo: se actualiza sin perder el lugar.
export function updateText(text) {
  if (!P.active) return;
  const wasListening = !!(P.voice && P.voice.on);
  P.raw = text;
  renderText(true);
  layout();
  if (wasListening && P.playing) startVoice();
}

window.addEventListener('popstate', (e) => { // botón «atrás» de Android
  if (!P.active || (e.state && e.state.prompter)) return;
  takeLead();
  exitPrompter(true);
});
window.addEventListener('resize', () => { if (P.active) layout(); });

/* ---------- Pantalla siempre encendida ---------- */
let wakeLock = null;
let wakeVideo = null;
let wakeTimer = 0;

async function keepAwake() {
  if ('wakeLock' in navigator) {
    try { wakeLock = await navigator.wakeLock.request('screen'); return; } catch { /* usa alternativa */ }
  }
  // Alternativa para http: un video diminuto reproduciéndose evita que la pantalla se apague.
  const c = document.createElement('canvas');
  c.width = c.height = 2;
  const ctx = c.getContext('2d');
  let n = 0;
  const paint = () => { ctx.fillStyle = n++ % 2 ? '#000' : '#010101'; ctx.fillRect(0, 0, 2, 2); };
  paint();
  clearInterval(wakeTimer);
  wakeTimer = setInterval(paint, 1000);
  if (!wakeVideo) {
    wakeVideo = document.createElement('video');
    wakeVideo.muted = true;
    wakeVideo.playsInline = true;
    wakeVideo.setAttribute('playsinline', '');
    wakeVideo.className = 'wake-video';
    document.body.append(wakeVideo);
  }
  if (!c.captureStream) return;
  wakeVideo.srcObject = c.captureStream(1);
  wakeVideo.play().catch(() => {});
}

function releaseWake() {
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  clearInterval(wakeTimer);
  wakeTimer = 0;
  if (wakeVideo) { wakeVideo.pause(); wakeVideo.srcObject = null; }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && P.active) keepAwake();
  if (document.hidden && P.playing) leading = false; // oculta, la lectura se detiene: otro dispositivo toma el mando
});

/* ---------- Pantalla táctil ---------- */
const pointers = new Map();
let gesture = null;

const pinchDist = () => {
  const [a, b] = [...pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
};

// Convierte un desplazamiento en pantalla al eje vertical del texto (considera giro y espejo).
function toLocalY(dx, dy) {
  let ly = P.rotated ? -dx : dy;
  if (settings.mirrorY) ly = -ly;
  return ly;
}

el.viewport.addEventListener('pointerdown', (e) => {
  el.viewport.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    gesture = { type: 'tap', x0: e.clientX, y0: e.clientY, t0: performance.now() };
  } else if (pointers.size === 2) {
    gesture = { type: 'pinch', d0: pinchDist() || 1, font0: settings.fontSize };
  }
});

el.viewport.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev || !gesture) return;
  const cur = { x: e.clientX, y: e.clientY };
  pointers.set(e.pointerId, cur);

  if (gesture.type === 'pinch' && pointers.size >= 2) {
    const g = gesture; // al soltar los dedos `gesture` cambia antes de que corra el frame
    g.size = Math.round(g.font0 * pinchDist() / g.d0 / 2) * 2;
    if (!g.raf) {
      g.raf = requestAnimationFrame(() => {
        g.raf = 0;
        if (g.size !== settings.fontSize) { setFont(g.size, false); toast(`Letra ${settings.fontSize}px`); }
      });
    }
    return;
  }
  if (gesture.type === 'tap' && Math.hypot(cur.x - gesture.x0, cur.y - gesture.y0) > 10) gesture.type = 'drag';
  if (gesture.type === 'drag') {
    takeLead();
    seekBy(-toLocalY(cur.x - prev.x, cur.y - prev.y));
    postState();
  }
});

function endPointer(e) {
  if (!pointers.delete(e.pointerId) || !gesture) return;
  if (gesture.type === 'tap' && performance.now() - gesture.t0 < 400) {
    if (P.needFullscreen) goFullscreen().then(() => { if (P.active) relayout(); });
    else { takeLead(); toggle(); }
  }
  if (gesture.type === 'pinch') { saveSettings(); postState(); emit('settings'); }
  gesture = pointers.size ? { type: 'none' } : null;
}
el.viewport.addEventListener('pointerup', endPointer);
el.viewport.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); gesture = null; });

el.viewport.addEventListener('wheel', (e) => {
  e.preventDefault();
  takeLead();
  seekBy(settings.mirrorY ? -e.deltaY : e.deltaY);
  postState();
}, { passive: false });

el.hud.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-action]');
  if (b) { b.blur(); doAction(b.dataset.action); }
});

/* ---------- Estado para el control remoto ---------- */
let stateTimer = 0;
let stateBeat = true;
// beat: aviso periódico (latido), no una acción del usuario.
export function postState(beat = false) {
  if (!beat) stateBeat = false;
  if (stateTimer) return;
  stateTimer = setTimeout(() => {
    stateTimer = 0;
    const wasBeat = stateBeat;
    stateBeat = true;
    sendJSON('POST', '/api/state', {
      id: CLIENT_ID,
      active: P.active,
      playing: P.playing || P.counting,
      speed: settings.speed,
      wpm: P.active ? wpm() : 0,
      fontSize: settings.fontSize,
      name: P.active ? P.name : '',
      progress: progress(),
      remaining: remaining(),
      // Para los dispositivos que siguen a este:
      lead: leading,
      beat: wasBeat,
      script: current()?.id || null,
      counting: P.counting,
      countLeft: P.countLeft,
      // Detenido en una pausa o siguiendo la voz: los demás solo copian la posición.
      rate: P.playing && P.max && !P.holdUntil && !(P.voice && P.voice.on) ? (F ? F.rate : pxPerSec() / P.max) : 0,
    }).catch(() => {});
  }, 80);
}

// Comandos del control remoto (/remote): llegan por el canal en tiempo real.
on('server', (m) => {
  if (m.type !== 'cmd') return;
  if (m.action === 'status') postState(true); // alguien acaba de conectarse y pide el estado
  else doAction(m.action, m.value, false);    // solo actúa si la pantalla de lectura está abierta
});

// Al conectarse, pide el estado para ponerse al día con el dispositivo que lidera.
on('conn', (up) => { if (up) sendJSON('POST', '/api/cmd', { action: 'status' }).catch(() => {}); });

// Latido: el control remoto sabe que hay un teleprompter abierto aunque esté en pausa.
setInterval(() => { if (!document.hidden) postState(true); }, 3000);
