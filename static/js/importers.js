// Lectura de archivos de guion: .txt/.md (UTF-8 o ANSI), .srt/.vtt y .docx, sin librerías externas.

export async function importFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.docx')) return docxToText(file);
  let text = decodeText(new Uint8Array(await file.arrayBuffer()));
  if (/\.(srt|vtt)$/.test(name)) text = subtitlesToText(text);
  return text.replace(/\r\n?/g, '\n');
}

export const fileTitle = (file) => file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Guion importado';

function decodeText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); } // .txt guardados en Windows (ANSI)
}

function subtitlesToText(text) {
  return text.replace(/\r\n?/g, '\n').split('\n')
    .filter((l) => !/^\s*\d+\s*$/.test(l) && !l.includes('-->') && !/^WEBVTT/.test(l))
    .map((l) => l.replace(/<[^>]+>/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
}

// Lector mínimo de .docx (ZIP + word/document.xml).
async function docxToText(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('No parece un archivo .docx válido.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const fname = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    if (fname === 'word/document.xml') {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = buf.subarray(start, start + csize);
      const xml = method === 0 ? data : await inflateRaw(data);
      return wordXmlToText(new TextDecoder().decode(xml));
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('El .docx no contiene document.xml.');
}

async function inflateRaw(data) {
  if (!('DecompressionStream' in window)) throw new Error('Este navegador no puede abrir .docx; guárdalo como .txt.');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function wordXmlToText(xml) {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const paragraphs = [];
  for (const para of doc.getElementsByTagNameNS(W, 'p')) {
    let s = '';
    for (const node of para.getElementsByTagNameNS(W, '*')) {
      if (node.localName === 't') s += node.textContent;
      else if (node.localName === 'tab') s += '\t';
      else if (node.localName === 'br' || node.localName === 'cr') s += '\n';
    }
    paragraphs.push(s);
  }
  return paragraphs.join('\n');
}
