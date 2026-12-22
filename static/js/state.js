import { load, save } from './util.js';

export const DEFAULTS = {
  orientation: 'auto', mirrorX: false, mirrorY: false,
  fontSize: 56, lineHeight: 1.35, margin: 6, align: 'left',
  fontFamily: "system-ui, Roboto, 'Segoe UI', sans-serif", bold: true,
  textColor: '#ffffff', bgColor: '#000000',
  columnWidth: 0,     // caracteres por línea (aprox.); 0 = sin límite. Menos ancho = los ojos casi no se mueven
  emColor: '#ffd54a', // color del *énfasis*
  speed: 3, countdownOn: true, countdown: 3, guide: true, guidePos: 30,
  focus: 0,           // 0–90: cuánto se atenúa el texto lejos de la guía
  cuePause: 1.5,      // segundos que se detiene en [pausa]
  paraPause: 0,       // segundos que se detiene entre párrafos
  keyPoints: false,   // mostrar solo los puntos clave de cada párrafo
  quiet: true,        // ocultar la barra de progreso y los avisos mientras se lee
  hudLabels: true,
  scrollMode: 'auto', // 'auto' (velocidad fija) o 'voice' (sigue lo que dices)
  follow: true, // abrir el mismo guion y leer a la par del dispositivo donde se tocó algo por última vez
};

// Ajustes que se comparten entre dispositivos: todos, salvo la orientación (depende de cómo
// está puesta cada pantalla), el avance por voz (solo escucha el dispositivo que tiene el
// micrófono cerca) y el propio interruptor de «seguir».
export const LOOK = Object.keys(DEFAULTS).filter((k) => !['orientation', 'follow', 'scrollMode'].includes(k));

// Grupos para «Restaurar» por sección.
export const GROUPS = {
  screen: ['orientation', 'mirrorX', 'mirrorY'],
  text: ['fontSize', 'lineHeight', 'margin', 'columnWidth', 'align', 'fontFamily', 'bold', 'textColor', 'bgColor', 'emColor'],
  scroll: ['scrollMode', 'speed', 'countdownOn', 'countdown', 'guide', 'guidePos', 'focus', 'cuePause', 'paraPause', 'keyPoints', 'quiet', 'hudLabels'],
};

export const PRESETS = [
  {
    // La cámara del teléfono está arriba: la línea que lees queda pegada a la lente,
    // en una columna angosta para que los ojos no barran la pantalla.
    id: 'camera', name: 'Mirada a cámara (móvil)',
    values: { mirrorX: false, mirrorY: false, orientation: 'portrait', fontSize: 46, lineHeight: 1.3, margin: 4, columnWidth: 26, align: 'center', guide: true, guidePos: 7, focus: 75, quiet: true },
  },
  {
    id: 'glass', name: 'Cristal / beam splitter',
    values: { mirrorX: true, mirrorY: false, bgColor: '#000000', textColor: '#ffffff', fontSize: 64, margin: 8, columnWidth: 30, align: 'center', bold: true, guide: true, guidePos: 40, focus: 55 },
  },
  {
    id: 'phone', name: 'Lectura en el móvil',
    values: { mirrorX: false, mirrorY: false, orientation: 'portrait', fontSize: 44, lineHeight: 1.35, margin: 5, columnWidth: 0, align: 'left' },
  },
  {
    // Cámara web arriba del monitor: guía arriba y columna angosta y centrada bajo la cámara.
    id: 'desk', name: 'Monitor con cámara web',
    values: { mirrorX: false, mirrorY: false, orientation: 'auto', fontSize: 64, lineHeight: 1.35, margin: 10, columnWidth: 32, align: 'center', guidePos: 12, focus: 60 },
  },
  {
    id: 'contrast', name: 'Alto contraste',
    values: { textColor: '#ffeb3b', bgColor: '#000000', bold: true, fontFamily: "Verdana, 'DejaVu Sans', sans-serif", lineHeight: 1.45 },
  },
];

export const settings = { ...DEFAULTS, ...load('tp.settings', {}) };
if (settings.countdown < 1) { settings.countdownOn = false; settings.countdown = DEFAULTS.countdown; } // ajustes de una versión anterior

export const saveSettings = () => save('tp.settings', settings);

export const pxPerSec = (s = settings) => s.speed * s.fontSize * 0.3;
export const linePx = (s = settings) => s.fontSize * s.lineHeight;
export const columnChars = (s = settings) => (s.columnWidth ? Math.max(12, s.columnWidth) : 0);

// Tamaño (px CSS) de la pantalla donde se leerá, respetando la orientación elegida.
export function targetSize(s = settings) {
  let W = screen.width || innerWidth;
  let H = screen.height || innerHeight;
  const landscape = s.orientation === 'landscape' || (s.orientation === 'auto' && innerWidth > innerHeight);
  if (landscape !== W > H) [W, H] = [H, W];
  return { W, H };
}

// Palabras por minuto aproximadas con los ajustes actuales (para mostrar la velocidad en un idioma humano).
export function estimateWpm(s = settings) {
  const { W } = targetSize(s);
  let usable = W * (1 - (2 * s.margin) / 100);
  if (s.columnWidth) usable = Math.min(usable, columnChars(s) * s.fontSize * 0.55); // 1ch ≈ 0,55 em
  const charWidth = s.fontSize * (s.bold ? 0.58 : 0.53);
  const wordsPerLine = Math.max(1, usable / charWidth / 6);
  const linesPerSec = pxPerSec(s) / linePx(s);
  return Math.max(1, Math.round(linesPerSec * wordsPerLine * 60));
}
