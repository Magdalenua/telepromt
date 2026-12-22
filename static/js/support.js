// Botón «Invítame un café». Es un enlace normal a Ko-fi: no carga código, imágenes ni cookies de terceros.
import { $$ } from './util.js';
import { KOFI_USER } from './config.js';

export function kofiUrl(user = KOFI_USER) {
  return typeof user === 'string' && /^[A-Za-z0-9_]{1,50}$/.test(user) ? `https://ko-fi.com/${user}` : null;
}

export function setupSupport(user = KOFI_USER) {
  const url = kofiUrl(user);
  for (const box of $$('[data-support]')) {
    box.hidden = !url;
    const a = box.querySelector('a');
    if (url) a.href = url; else a.removeAttribute('href');
  }
}
