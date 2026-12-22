// Lo que solo aparece en la demo de GitHub Pages: avisos, guion de muestra y descarga.
import { $, $$, load, save } from './util.js';
import { DEMO, REPO } from './config.js';
import * as library from './library.js';

const SAMPLE = `¡Hola! Este es un guion de muestra. [sonríe]

Pulsa *Leer* y el texto empezará a avanzar solo.
Toca la pantalla para pausar.
Arrástrala para moverte.

[pausa]

Lo que va entre asteriscos se *resalta*.
Lo que va entre corchetes es una nota para ti.
Y con la palabra pausa, el texto te espera.

La franja roja marca la línea que estás leyendo.
Ponla cerca de la cámara y *parecerá que no lees*.

En Ajustes puedes cambiar la letra, la velocidad y los colores.
También hay un modo espejo, para usarlo con un cristal.

Ahora borra este texto, escribe el tuyo y pruébalo.`;

let offered = false;

export function setupDemo() {
  for (const el of $$('[data-demo]')) el.hidden = !DEMO;
  for (const el of $$('[data-app]')) el.hidden = DEMO;
  if (!DEMO) return;

  const repo = /^[\w.-]+\/[\w.-]+$/.test(REPO) ? `https://github.com/${REPO}` : null;
  const links = { '#get-repo': '', '#get-zip': '/archive/HEAD.zip', '#get-license': '#licencia' };
  for (const [sel, path] of Object.entries(links)) {
    if (repo) $(sel).href = repo + path; else $(sel).hidden = true;
  }
  for (const b of $$('[data-get]')) b.addEventListener('click', openDownload);

  if (!load('tp.demo', false)) {
    save('tp.demo', true);
    if (!library.list().length) library.setCurrent(library.create({ name: 'Guion de muestra', text: SAMPLE }).id);
  }
}

const openDownload = () => $('#get-dialog').showModal();

// Al terminar la primera lectura, cuando ya se vio cómo funciona. Una sola vez por visita.
export function offerDownload(toast) {
  if (offered) return;
  offered = true;
  toast('¿Te sirvió? Úsalo con tu teléfono y tu PC', { action: 'Llévatelo', onAction: openDownload, duration: 9000 });
}
