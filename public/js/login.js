const $ = (i) => document.getElementById(i);
let reg = false;
const setMode = (r) => {
  reg = r;
  $('nm').hidden = !r;
  $('tl').classList.toggle('on', !r); $('tr').classList.toggle('on', r);
  $('go').textContent = r ? 'Crear cuenta' : 'Entrar';
  $('p').autocomplete = r ? 'new-password' : 'current-password';
  $('e').textContent = '';
};
$('tl').onclick = () => setMode(false);
$('tr').onclick = () => setMode(true);

// Mensajes claros según el error
const explain = (msg, status) => {
  if (status === 401 || /incorrect/i.test(msg)) return 'Usuario o contraseña incorrectos.';
  if (/demasiados/i.test(msg)) return 'Demasiados intentos. Espera unos minutos.';
  if (/registro est/i.test(msg)) return 'El registro de nuevas cuentas está cerrado.';
  if (/ya existe/i.test(msg)) return 'Ese usuario ya existe. Elige otro.';
  if (/contraseña/i.test(msg)) return msg;
  return msg || 'No se pudo entrar. Inténtalo otra vez.';
};

$('f').onsubmit = async (ev) => {
  ev.preventDefault();
  $('e').textContent = '';
  const u = $('u').value.trim(), p = $('p').value;
  if (!u || !p) { $('e').textContent = 'Escribe usuario y contraseña.'; return; }
  $('go').disabled = true; $('go').textContent = 'Un momento...';
  try {
    const r = await fetch(`${window.SX_API}/api/auth/${reg ? 'register' : 'login'}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username: u, password: p, name: $('name').value.trim() }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || ''), { status: r.status });
    if (j.token) localStorage.setItem('sxTok', j.token);
    location.href = '/app.html';
  } catch (e) {
    $('e').textContent = explain(e.message, e.status);
    $('go').disabled = false; $('go').textContent = reg ? 'Crear cuenta' : 'Entrar';
  }
};

// Google: solo si el servidor lo tiene configurado
(async () => {
  let cfg = {};
  try { cfg = await (await fetch(window.SX_API+'/api/config', { credentials: 'same-origin' })).json(); } catch { return; }
  if (!cfg.googleClientId) return;
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = () => {
    window.google.accounts.id.initialize({
      client_id: cfg.googleClientId, ux_mode: 'popup',
      callback: async (resp) => {
        $('gmsg').textContent = '';
        const r = await fetch(window.SX_API+'/api/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ credential: resp.credential }) });
        if (r.ok) location.href = '/app.html'; else $('gmsg').textContent = (await r.json().catch(() => ({}))).error || 'No se pudo entrar con Google.';
      },
    });
    window.google.accounts.id.renderButton($('gbtn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 280 });
  };
  document.head.append(s);
})();
