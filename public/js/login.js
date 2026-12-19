const $ = (i) => document.getElementById(i);
let reg = false;
const mode = (r) => {
  reg = r;
  $('nm').hidden = !r;
  $('tl').classList.toggle('on', !r); $('tr').classList.toggle('on', r);
  $('go').textContent = r ? 'Crear cuenta' : 'Entrar';
  $('p').autocomplete = r ? 'new-password' : 'current-password';
  $('e').textContent = '';
};
$('tl').onclick = () => mode(false);
$('tr').onclick = () => mode(true);
$('eye').onclick = () => { const p = $('p'); p.type = p.type === 'password' ? 'text' : 'password'; $('eye').textContent = p.type === 'password' ? 'Ver' : 'Ocultar'; };
const pickErr = (m) => m.replace('Usuario o contraseña incorrectos.', 'Usuario o contraseña incorrectos. Revisa mayúsculas.');
$('f').onsubmit = async (ev) => {
  ev.preventDefault();
  $('e').textContent = '';
  const u = $('u').value.trim(), p = $('p').value;
  if (!u || !p) { $('e').textContent = 'Escribe usuario y contraseña.'; return; }
  $('go').disabled = true; $('go').textContent = 'Un momento...';
  try {
    const r = await fetch(`/api/auth/${reg ? 'register' : 'login'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: p, name: $('name').value }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'No se pudo entrar.');
    location.replace('/app.html');
  } catch (e) {
    $('e').textContent = pickErr(e.message);
    $('go').disabled = false; $('go').textContent = reg ? 'Crear cuenta' : 'Entrar';
  }
};
