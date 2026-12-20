const $ = (i) => document.getElementById(i);
const post = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'No se pudo entrar.');
  return j;
};

// Inicio de sesión con Google (Google Identity Services)
async function initGoogle() {
  let cfg = {};
  try { cfg = await (await fetch('/api/config')).json(); } catch { /* sin config */ }
  if (!cfg.googleClientId) {
    $('gmsg').textContent = 'El inicio con Google aún no está configurado en el servidor. Usa usuario y contraseña.';
    $('pw').open = true;
    return;
  }
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.defer = true;
  s.onload = () => {
    window.google.accounts.id.initialize({
      client_id: cfg.googleClientId,
      callback: async (resp) => {
        $('gmsg').textContent = '';
        try { await post('/api/auth/google', { credential: resp.credential }); location.href = '/'; }
        catch (e) { $('gmsg').textContent = e.message; }
      },
      ux_mode: 'popup',
    });
    window.google.accounts.id.renderButton($('gbtn'), { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'left', width: 280 });
  };
  s.onerror = () => { $('gmsg').textContent = 'No se pudo cargar Google. Revisa tu conexión.'; $('pw').open = true; };
  document.head.append(s);
}
initGoogle();

$('f').onsubmit = async (ev) => {
  ev.preventDefault(); $('e').textContent = '';
  const u = $('u').value.trim(), p = $('p').value;
  if (!u || !p) { $('e').textContent = 'Escribe usuario y contraseña.'; return; }
  $('go').disabled = true; $('go').textContent = 'Un momento...';
  try { await post('/api/auth/login', { username: u, password: p }); location.href = '/'; }
  catch (e) { $('e').textContent = e.message; $('go').disabled = false; $('go').textContent = 'Entrar'; }
};
