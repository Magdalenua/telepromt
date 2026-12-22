// Formato del guion: notas de dirección, énfasis, pausas, modo «puntos clave» y división en frases.
import { escapeHtml } from './util.js';

// Notas que detienen el desplazamiento: [pausa], [pausa 2], [respira], [silencio 1.5 s]…
const PAUSE_RE = /^\s*(pausa larga|pausa|respira|respiro|silencio|pause)\b\s*(\d+(?:[.,]\d+)?)?/i;
// [corchetes] = nota de dirección · *asteriscos* = énfasis
const MARK_RE = /\[([^\]\n]*)\]|\*([^*\n]+)\*/g;

function cueHtml(inner) {
  const m = inner.match(PAUSE_RE);
  if (!m) return `<span class="cue">[${escapeHtml(inner)}]</span>`;
  const secs = m[2] ? Number(m[2].replace(',', '.')) : /larga/i.test(m[1]) ? 'long' : '';
  return `<span class="cue pause" data-s="${secs}">[${escapeHtml(inner)}]</span>`;
}

// Texto común: los cambios de párrafo llevan una marca invisible (para la pausa entre párrafos)
// y, si se sigue la voz, cada palabra va en su propio elemento para ubicarla en pantalla.
function plainHtml(s, words) {
  const wrap = (t) => {
    const e = escapeHtml(t);
    return words ? e.replace(/\S+/g, (w) => `<span class="w">${w}</span>`) : e;
  };
  return s.split(/(\n[ \t]*\n\s*)/).map((part, i) =>
    i % 2 ? `\n<span class="pb"></span>${part.slice(1)}` : wrap(part)).join('');
}

export function scriptToHtml(text, { words = false } = {}) {
  const src = text.trim();
  let html = '';
  let last = 0;
  for (const m of src.matchAll(MARK_RE)) {
    html += plainHtml(src.slice(last, m.index), words);
    html += m[1] !== undefined ? cueHtml(m[1]) : `<strong class="em">${plainHtml(m[2], words)}</strong>`;
    last = m.index + m[0].length;
  }
  return html + plainHtml(src.slice(last), words);
}

/* ---------- Puntos clave ---------- */
// Cada párrafo se reduce a lo marcado con *énfasis*; si no tiene, a sus primeras palabras.
// Así se habla con palabras propias en vez de leer.
const KEY_WORDS = 7;

export function keyPoints(text) {
  return text.trim().split(/\n[ \t]*\n/).map((par) => {
    const marks = [...par.matchAll(/\*([^*\n]+)\*/g)].map((m) => m[1].trim());
    if (marks.length) return `• ${marks.join(' · ')}`;
    const bare = par.replace(/\[[^\]\n]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!bare) return par.trim(); // solo notas de dirección
    const words = bare.split(' ');
    // Primera oración, o sus primeras frases (hasta la coma o los dos puntos) si es larga.
    let take = [];
    for (const clause of bare.split(/(?<=[.!?…])\s/)[0].split(/(?<=[,;:])\s/)) {
      const c = clause.split(' ');
      if (take.length && take.length + c.length > KEY_WORDS) break;
      take = take.concat(c);
    }
    if (take.length > KEY_WORDS + 3) take = take.slice(0, KEY_WORDS);
    const more = take.length < words.length;
    return `• ${take.join(' ').replace(more ? /[,;:.]$/ : /[,;:]$/, '')}${more ? '…' : ''}`;
  }).filter(Boolean).join('\n\n');
}

/* ---------- Una idea por línea ---------- */
const MAX_LINE = 48; // más largo que esto se intenta partir en una coma o un conector
const MIN_PART = 14;
const CONNECTORS = /\s(?=(pero|porque|aunque|sino|mientras|cuando|así que|o sea|es decir|sin embargo|entonces|por eso|ya que|para que)\s)/gi;

// Posiciones de `s` que están dentro de [notas] o *énfasis*: ahí no se corta.
function protectedAt(s) {
  const prot = new Uint8Array(s.length + 1);
  for (const m of s.matchAll(MARK_RE)) prot.fill(1, m.index + 1, m.index + m[0].length);
  return prot;
}

function splitLong(p) {
  if (p.length <= MAX_LINE) return [p];
  const prot = protectedAt(p);
  const cuts = [];
  for (const m of p.matchAll(/,\s/g)) cuts.push(m.index + 1);
  for (const m of p.matchAll(CONNECTORS)) cuts.push(m.index);
  for (const m of p.matchAll(/\s(?=[yo]\s)/g)) cuts.push(m.index); // «y» / «o»: solo si quedan partes largas
  const mid = p.length / 2;
  let best = -1;
  for (const c of cuts) {
    if (prot[c] || c < MIN_PART || p.length - c < MIN_PART) continue;
    const isYo = /^\s[yo]\s/.test(p.slice(c, c + 3));
    if (isYo && (c < 22 || p.length - c < 22)) continue;
    if (best < 0 || Math.abs(c - mid) < Math.abs(best - mid)) best = c;
  }
  if (best < 0) return [p];
  return [...splitLong(p.slice(0, best).trim()), ...splitLong(p.slice(best).trim())];
}

// El punto de una abreviatura («Dr. Pérez», «EE. UU.») o de una inicial («J. Pérez») no termina la oración.
const ABBR_RE = /(?:^|[^\p{L}])(?:(?:dr|dra|dres|sr|sra|sres|srta|prof|profa|lic|ing|arq|gral|cnel|cap|tte|sgto|mons|sto|sta|dña|mr|mrs|ms|av|avda|núm|pág|págs|art|vol|fig|ee|ff|rr|jj|dd|p\. ?ej)|\p{L})\.$/iu;

export function splitIdeas(text) {
  return text.trim().split(/\n[ \t]*\n/).map((par) => {
    const flat = par.replace(/[ \t]*\n[ \t]*/g, ' ').replace(/[ \t]+/g, ' ').trim();
    const prot = protectedAt(flat);
    const sentences = [];
    let start = 0;
    for (const m of flat.matchAll(/[.!?…;:]+["»”)]?\s+(?=[\p{Lu}¿¡"«“(\[])/gu)) {
      const end = m.index + m[0].length;
      if (prot[m.index]) continue;
      if (/^\.\s/.test(m[0]) && ABBR_RE.test(flat.slice(start, m.index + 1))) continue;
      sentences.push(flat.slice(start, end).trim());
      start = end;
    }
    sentences.push(flat.slice(start).trim());
    return sentences.filter(Boolean).flatMap(splitLong).join('\n');
  }).join('\n\n');
}
