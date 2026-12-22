// Tema antes de pintar para evitar el parpadeo.
try { const t = JSON.parse(localStorage.getItem('tp.theme')); if (t && t !== 'auto') document.documentElement.dataset.theme = t; } catch {}
