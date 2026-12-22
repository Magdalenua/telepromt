// Pantalla del PIN. El QR lo trae después de «#», una parte de la dirección que el navegador
// no envía al servidor ni queda en sus registros.
'use strict';
const input = document.getElementById('login-pin');
const button = document.getElementById('login-btn');
const errorBox = document.getElementById('login-error');

async function login(pin) {
  button.disabled = true;
  errorBox.hidden = true;
  let message = 'No se encuentra el servidor. ¿Sigue abierto en la PC?';
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    if (res.ok) {
      // Sin el «#pin=…», la misma dirección abre ya la app.
      history.replaceState(null, '', location.pathname);
      location.reload();
      return;
    }
    message = (await res.json()).error || message;
  } catch { /* sin conexión: se muestra el mensaje */ }
  button.disabled = false;
  errorBox.textContent = message;
  errorBox.hidden = false;
  input.select();
}

document.getElementById('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  login(input.value.trim());
});

const fromQr = /^#pin=(\d{6})$/.exec(location.hash);
if (fromQr) {
  history.replaceState(null, '', location.pathname);
  login(fromQr[1]);
} else {
  input.focus();
}
