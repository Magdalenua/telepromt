// Teclado, control selfie Bluetooth y presentadores: mapeo de teclas a acciones.
import { $, load, save, emit } from './util.js';
import { isActive, doAction } from './prompter.js';

export const ACTIONS = {
  toggle: 'Reproducir / pausar',
  back: 'Retroceder una línea',
  forward: 'Avanzar una línea',
  speedUp: 'Más velocidad',
  speedDown: 'Menos velocidad',
  fontUp: 'Letra más grande',
  fontDown: 'Letra más pequeña',
  restart: 'Volver al inicio',
  mirrorX: 'Espejo horizontal',
  mirrorY: 'Espejo vertical',
  exit: 'Salir de la lectura',
};

export const DEFAULT_KEYS = {
  ' ': 'toggle', Enter: 'toggle', MediaPlayPause: 'toggle',
  AudioVolumeUp: 'toggle', VolumeUp: 'toggle',
  AudioVolumeDown: 'back', VolumeDown: 'back',
  PageDown: 'toggle', PageUp: 'back',
  ArrowUp: 'back', ArrowDown: 'forward',
  ArrowRight: 'speedUp', ArrowLeft: 'speedDown',
  MediaTrackNext: 'speedUp', MediaTrackPrevious: 'speedDown',
  '+': 'fontUp', '-': 'fontDown', Home: 'restart', Escape: 'exit',
};

const KEY_NAMES = {
  ' ': 'Espacio', Enter: 'Enter', AudioVolumeUp: 'Subir volumen', AudioVolumeDown: 'Bajar volumen',
  VolumeUp: 'Subir volumen', VolumeDown: 'Bajar volumen', MediaPlayPause: 'Play/Pausa',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc',
  PageUp: 'Re Pág', PageDown: 'Av Pág', Home: 'Inicio',
  MediaTrackNext: 'Pista siguiente', MediaTrackPrevious: 'Pista anterior',
};

let keymap = load('tp.keys', null) || { ...DEFAULT_KEYS };
let learning = null;

function keyId(e) {
  if (e.key && e.key !== 'Unidentified' && e.key !== 'Process') return e.key;
  if (e.code) return `code:${e.code}`;
  return `keyCode:${e.keyCode}`;
}
export const keyLabel = (id) => KEY_NAMES[id] || id;
export const keysFor = (action) => Object.keys(keymap).filter((id) => keymap[id] === action).map(keyLabel);

function changed() {
  save('tp.keys', keymap);
  renderKeymap();
  emit('keys');
}

export function renderKeymap() {
  const box = $('#keymap');
  box.innerHTML = '';
  for (const [action, label] of Object.entries(ACTIONS)) {
    const row = document.createElement('div');
    row.className = 'keyrow';
    const name = document.createElement('span');
    name.className = 'keyrow-name';
    name.textContent = label;
    const chips = document.createElement('span');
    chips.className = 'keyrow-chips';
    for (const [id, a] of Object.entries(keymap)) {
      if (a !== action) continue;
      const chip = document.createElement('span');
      chip.className = 'chip';
      const kbd = document.createElement('kbd');
      kbd.textContent = keyLabel(id);
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'chip-x';
      x.innerHTML = '<svg class="i" aria-hidden="true"><use href="icons.svg#x"></use></svg>';
      x.setAttribute('aria-label', `Quitar ${keyLabel(id)} de «${label}»`);
      x.addEventListener('click', () => { delete keymap[id]; changed(); });
      chip.append(kbd, x);
      chips.append(chip);
    }
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn btn-sm btn-ghost';
    add.textContent = '+ Asignar';
    add.setAttribute('aria-label', `Asignar una tecla a «${label}»`);
    add.addEventListener('click', () => {
      learning = action;
      $('#learn-action').textContent = label;
      $('#learn-dialog').showModal();
    });
    row.append(name, chips, add);
    box.append(row);
  }
}

export function resetKeys() {
  keymap = { ...DEFAULT_KEYS };
  changed();
}

$('#learn-cancel').addEventListener('click', () => $('#learn-dialog').close());
$('#learn-dialog').addEventListener('close', () => (learning = null));

const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

document.addEventListener('keydown', (e) => {
  const id = keyId(e);
  const last = $('#last-key');
  if (last) last.textContent = `${keyLabel(id)}  (code: ${e.code || '—'}, keyCode: ${e.keyCode})`;

  if (learning) {
    if (id === 'Escape') return; // Esc cierra el diálogo, no se asigna
    e.preventDefault();
    e.stopPropagation();
    keymap[id] = learning;
    learning = null;
    $('#learn-dialog').close();
    changed();
    emit('toast', { message: `«${keyLabel(id)}» asignado` });
    return;
  }

  if (isActive()) {
    const action = keymap[id];
    if (!action) return;
    e.preventDefault();
    if (e.repeat && (action === 'toggle' || action === 'exit' || action === 'restart')) return;
    doAction(action);
    return;
  }

  // Atajos del editor.
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    emit('shortcut', 'start');
  } else if (e.key === '?' && !typing(e.target) && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    emit('shortcut', 'help');
  }
}, true);
