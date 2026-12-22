// Vista previa en vivo: dibuja la pantalla de lectura a escala con los mismos estilos del teleprompter.
import { $ } from './util.js';
import { settings, linePx, targetSize, estimateWpm } from './state.js';
import { styleText, focusMask } from './prompter.js';
import { scriptToHtml, keyPoints } from './format.js';

const SAMPLE = 'Así se verá tu guion durante la lectura. [pausa]\n\nAjusta el tamaño de letra, los márgenes y el *ancho de la columna* hasta que lo leas cómodo a la distancia de la cámara.\n\nLa franja marca la línea que estás leyendo.';

const frame = $('#preview-frame');
const stage = $('#preview-stage');
const mirror = $('#preview-mirror');
const text = $('#preview-text');
const guide = $('#preview-guide');
const dims = $('#preview-dims');

let getText = () => '';
let raf = 0;
let lastHtmlSource = null;

export function initPreview(textSource) {
  getText = textSource;
  new ResizeObserver(() => schedulePreview()).observe(frame.parentElement);
  schedulePreview();
}

export function schedulePreview() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; draw(); });
}

function draw() {
  if (!frame.offsetParent) return; // pestaña oculta: se dibuja al mostrarse
  const s = settings;
  const { W, H } = targetSize(s);
  const box = frame.parentElement;
  const maxW = box.clientWidth;
  const maxH = innerWidth >= 1100 ? innerHeight * 0.62 : innerHeight * 0.34;
  const scale = Math.min(maxW / W, maxH / H);
  frame.style.width = `${Math.round(W * scale)}px`;
  frame.style.height = `${Math.round(H * scale)}px`;
  Object.assign(stage.style, { width: `${W}px`, height: `${H}px`, transform: `scale(${scale})`, background: s.bgColor });

  // Solo el comienzo del guion: suficiente para llenar la pantalla sin costo con textos largos.
  let source = (getText() || '').slice(0, 1500) || SAMPLE;
  if (s.keyPoints) source = keyPoints(source);
  if (source !== lastHtmlSource) { text.innerHTML = scriptToHtml(source); lastHtmlSource = source; }
  styleText(text, s);

  const guideY = Math.round(H * s.guidePos / 100);
  text.style.paddingTop = `${guideY}px`;
  mirror.style.transform = `scale(${s.mirrorX ? -1 : 1}, ${s.mirrorY ? -1 : 1})`;
  const lh = linePx(s);
  focusMask(mirror, s, guideY, lh);
  guide.hidden = !s.guide;
  Object.assign(guide.style, {
    height: `${lh}px`,
    top: `${s.mirrorY ? H - guideY - lh : guideY}px`,
    transform: `scaleX(${s.mirrorX ? -1 : 1})`,
  });

  const orient = W > H ? 'Horizontal' : 'Vertical';
  dims.textContent = `${orient} · ${W}×${H} · ≈${estimateWpm(s)} palabras/min`;
}
