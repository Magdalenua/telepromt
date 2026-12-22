// Portada de GitHub Pages: muestra animada, texto en vivo y enlaces de descarga.
import { REPO } from './demo/js/config.js';
import { setupSupport } from './demo/js/support.js';

const $ = (sel) => document.querySelector(sel);

setupSupport();
if (/^[\w.-]+\/[\w.-]+$/.test(REPO)) {
  for (const a of document.querySelectorAll('[data-repo]')) {
    a.href = `https://github.com/${REPO}${a.dataset.repo}`;
    a.hidden = false;
  }
}

/* ---------- Muestra de lectura ---------- */
const START = 86;                 // la primera línea empieza en la franja roja
const SPEEDS = [14, 22, 32, 46, 64]; // px por segundo
const screen = $('#screen'), roll = $('#roll'), play = $('#play'), mirror = $('#mirror');
let speed = 2, offset = 0, last = 0, frame = 0, visible = true, mirrored = false;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;

function draw() {
  roll.style.transform = `translateY(${START - offset}px)${mirrored ? ' scaleX(-1)' : ''}`;
}
function tick(now) {
  offset += SPEEDS[speed] * Math.min(now - last, 100) / 1000;
  last = now;
  if (offset > roll.offsetHeight) offset = -200; // vuelve a entrar desde abajo
  draw();
  frame = requestAnimationFrame(tick);
}
function update() {
  cancelAnimationFrame(frame);
  play.textContent = playing ? 'Pausar' : 'Leer';
  $('#slower').disabled = speed === 0;
  $('#faster').disabled = speed === SPEEDS.length - 1;
  if (playing && visible) { last = performance.now(); frame = requestAnimationFrame(tick); }
}
const toggle = () => { playing = !playing; update(); };
play.addEventListener('click', toggle);
screen.addEventListener('click', toggle);
$('#slower').addEventListener('click', () => { speed = Math.max(0, speed - 1); update(); });
$('#faster').addEventListener('click', () => { speed = Math.min(SPEEDS.length - 1, speed + 1); update(); });
mirror.addEventListener('click', () => {
  mirrored = !mirrored;
  mirror.setAttribute('aria-pressed', String(mirrored));
  draw();
});
new IntersectionObserver(([e]) => { visible = e.isIntersecting; update(); }).observe(screen);
draw();
update();

/* ---------- Texto en vivo ---------- */
const input = $('#try'), output = $('#mirror-text');
function show(text) {
  output.replaceChildren(...text.split(/(\[[^\]\n]*\]|\*[^*\n]+\*)/).map((part) => {
    const tag = /^\[.*\]$/.test(part) ? 'i' : /^\*.+\*$/.test(part) ? 'mark' : null;
    if (!tag) return part;
    const el = document.createElement(tag);
    el.textContent = tag === 'mark' ? part.slice(1, -1) : part;
    return el;
  }));
}

/* ---------- Animación: de la PC al teléfono ---------- */
const desk = $('#desk'), typed = $('#typed'), caption = $('#caption'), toggleShow = $('#show-toggle'), steps = $('#steps');
const FULL = input.value;
const FIRST = FULL.slice(0, FULL.indexOf('\n\n')); // lo que se escribe antes de conectar el teléfono
let run = 0, paused = false, onScreen = false; // cada reproducción tiene su número: al cambiar, la anterior se detiene

// Avanza con el reloj de la pantalla y se detiene en pausa o fuera de la vista. Falso = se interrumpió.
function during(ms, id, onStep = () => {}) {
  return new Promise((resolve) => {
    let done = 0, before = performance.now();
    const step = (now) => {
      if (id !== run) return resolve(false);
      if (!paused && onScreen) done += Math.min(Math.max(now - before, 0), 100);
      before = now;
      onStep(Math.min(done / ms, 1));
      if (done >= ms) resolve(true); else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
const typeText = (from, to, id, both) => during((to.length - from.length) * 55, id, (p) => {
  const text = to.slice(0, from.length + Math.round((to.length - from.length) * p));
  if (text === typed.textContent) return;
  typed.textContent = text;
  if (both) show(text);
});
function scene(step, phone, text) {
  caption.textContent = text;
  desk.dataset.phone = phone;
  for (const li of steps.children) li.classList.toggle('on', li.contains(steps.querySelector(`[data-step="${step}"]`)));
}
function refresh() {
  const playingShow = desk.classList.contains('playing');
  desk.classList.toggle('paused', paused || !onScreen);
  toggleShow.textContent = !playingShow ? 'Repetir' : paused ? 'Seguir' : 'Pausar';
}
function finish(text) {
  run++;
  paused = false;
  desk.classList.remove('playing', 'sending');
  delete desk.dataset.phone;
  steps.classList.remove('running');
  output.style.transform = '';
  caption.textContent = text;
  show(input.value);
  refresh();
}
async function playShow(from = 1) {
  started = true;
  const id = ++run;
  paused = false;
  input.value = FULL;
  output.style.transform = '';
  desk.classList.remove('sending');
  desk.classList.add('playing');
  steps.classList.add('running');
  if (from === 1) {
    typed.textContent = '';
    show('');
    scene(1, 'off', 'Escribes tu guion en la PC');
    refresh();
    if (!await during(700, id) || !await typeText('', FIRST, id, false) || !await during(600, id)) return;
  }
  if (from <= 2) {
    typed.textContent = FIRST;
    scene(2, 'scan', 'Escaneas el código QR con el teléfono');
    refresh();
    if (!await during(2800, id)) return;
    scene(2, 'ok', 'El teléfono se conecta por Wi-Fi');
    if (!await during(1300, id)) return;
    show(FIRST);
    scene(2, 'text', 'Lo que escribes aparece al instante');
    if (!await during(700, id)) return;
    desk.classList.add('sending');
    if (!await typeText(FIRST, FULL, id, true)) return;
    desk.classList.remove('sending');
    if (!await during(900, id)) return;
  }
  typed.textContent = FULL;
  show(FULL);
  scene(3, 'read', 'Pulsas Leer y el texto avanza mientras grabas');
  refresh();
  const guide = desk.querySelector('.guide');
  const top = guide.offsetTop - parseFloat(getComputedStyle(output).paddingTop); // primera línea en la franja
  const travel = output.offsetHeight - 2 * parseFloat(getComputedStyle(output).paddingTop) - guide.offsetHeight;
  if (!await during(600, id, (p) => { output.style.transform = `translateY(${top * p}px)`; })) return;
  if (!await during(Math.max(travel, 1) * 26, id, (p) => { output.style.transform = `translateY(${top - travel * p}px)`; })) return;
  if (!await during(900, id)) return;
  finish('Ahora escribe tú en la computadora');
}

// Al tocar el texto o escribir, la animación deja paso.
const takeOver = () => { if (desk.classList.contains('playing')) finish('Escribe y mira el teléfono'); };
for (const type of ['focus', 'pointerdown', 'input']) input.addEventListener(type, takeOver);
input.addEventListener('input', () => show(input.value));
toggleShow.addEventListener('click', () => {
  if (!desk.classList.contains('playing')) return playShow();
  paused = !paused;
  refresh();
});
steps.addEventListener('click', (e) => {
  const step = e.target.closest('[data-step]');
  if (!step) return;
  playShow(Number(step.dataset.step));
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('#show-bar').scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
});

// Dibujo con forma de QR: no contiene ningún enlace.
const eye = (x, y) => `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`;
let dots = eye(0, 0) + eye(14, 0) + eye(0, 14);
for (let i = 0; i < 441; i++) {
  const x = i % 21, y = Math.floor(i / 21);
  if ((x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12)) continue;
  if ((x * 7 + y * 13 + x * y * 5) % 11 < 5) dots += `M${x} ${y}h1v1h-1z`;
}
$('#qr').innerHTML = `<path fill="#06303a" fill-rule="evenodd" d="${dots}"/>`;

show(FULL);
let started = false;
new IntersectionObserver(([e]) => {
  onScreen = e.isIntersecting;
  if (e.intersectionRatio >= .5 && !started) {
    started = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { // sin animar hasta que se pida
      caption.textContent = 'Escribe y mira el teléfono';
      toggleShow.textContent = 'Ver animación';
      return;
    }
    if (document.activeElement !== input && input.value === FULL) return void playShow();
    caption.textContent = 'Escribe y mira el teléfono';
  }
  refresh();
}, { threshold: [0, .5] }).observe(desk);
