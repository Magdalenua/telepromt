// Avance por voz: escucha con el reconocimiento de voz del navegador y busca en el guion las
// últimas palabras dichas para saber por dónde vas. Si te detienes o improvisas, el texto espera.
const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;

export const voiceSupported = () => !!Rec;

export const normalize = (w) =>
  w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

const BACK = 6;    // palabras hacia atrás donde se busca (repetiste algo)
const NEAR = 30;   // hacia adelante, con poca evidencia
const FAR = 160;   // más lejos (te saltaste un trozo), pidiendo más coincidencias
const NET_TRIES = 3; // fallos de red seguidos antes de avisar que no hay reconocimiento
const SPOKEN = 8;  // últimas palabras dichas que se comparan

export class VoiceTracker {
  constructor(words, { onIndex, onError, onListening } = {}) {
    this.words = words.map(normalize);
    this.index = 0; // próxima palabra por decir
    this.on = false;
    this.rec = null;
    this.netFails = 0;
    this.cb = { onIndex, onError, onListening };
  }

  setIndex(i) { this.index = Math.max(0, Math.min(this.words.length, i)); }

  start(index = this.index) {
    this.setIndex(index);
    if (this.on) return;
    this.on = true;
    this.netFails = 0;
    this.listen();
  }

  stop() {
    this.on = false;
    clearTimeout(this.retry);
    if (this.rec) { try { this.rec.abort(); } catch { /* ya detenido */ } }
    this.rec = null;
    this.cb.onListening?.(false);
  }

  listen() {
    const rec = new Rec();
    rec.lang = /^es\b/i.test(navigator.language) ? navigator.language : 'es-ES';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => this.cb.onListening?.(true);
    rec.onresult = (e) => { this.netFails = 0; this.heard(e); };
    rec.onerror = (e) => {
      if (e.error === 'network') this.netFails++;
      if (this.netFails >= NET_TRIES || ['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(e.error)) {
        this.stop();
        this.cb.onError?.(e.error);
      } // «no-speech», «aborted» o un corte breve de red: se reintenta al terminar
    };
    // Chrome corta el reconocimiento tras un silencio o cada cierto tiempo: se vuelve a abrir.
    rec.onend = () => {
      if (this.rec !== rec) return;
      this.rec = null;
      this.cb.onListening?.(false);
      if (this.on) this.retry = setTimeout(() => this.on && this.listen(), this.netFails ? 1000 : 200);
    };
    this.rec = rec;
    try { rec.start(); } catch { /* ya iniciado */ }
  }

  heard(e) {
    let text = '';
    for (let i = Math.max(0, e.results.length - 2); i < e.results.length; i++) text += ` ${e.results[i][0].transcript}`;
    const spoken = text.split(/\s+/).map(normalize).filter(Boolean).slice(-SPOKEN);
    if (!spoken.length) return;
    const j = this.search(spoken, this.index - BACK, this.index + NEAR, 2) ??
              this.search(spoken, this.index + NEAR, this.index + FAR, 4);
    if (j !== null && j + 1 !== this.index) {
      this.index = j + 1;
      this.cb.onIndex?.(this.index);
    }
  }

  // Busca la posición j del guion donde termina lo dicho. Cuenta cuántas de las últimas palabras
  // aparecen en orden antes de j (tolerando palabras de más o de menos).
  search(spoken, from, to, need) {
    const S = this.words;
    const last = spoken.length - 1;
    from = Math.max(0, from);
    to = Math.min(S.length - 1, to);
    let best = null;
    let bestScore = 0;
    for (let j = from; j <= to; j++) {
      if (S[j] !== spoken[last]) continue;
      let score = 1;
      let p = j - 1;
      for (let k = last - 1; k >= 0 && p >= 0; k--) {
        for (let q = p; q >= Math.max(0, p - 2); q--) {
          if (S[q] === spoken[k]) { score++; p = q - 1; break; }
        }
      }
      // Una sola palabra solo cuenta si es la que sigue (o casi) y no es muy corta.
      const ok = score >= Math.min(need, spoken.length) &&
        (score > 1 || (S[j].length >= 4 && j >= this.index && j - this.index <= 3));
      if (!ok) continue;
      const better = score > bestScore || (score === bestScore && Math.abs(j - this.index) < Math.abs(best - this.index));
      if (better) { best = j; bestScore = score; }
    }
    return best;
  }
}
