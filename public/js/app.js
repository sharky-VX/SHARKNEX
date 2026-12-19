const $ = (i) => document.getElementById(i);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IC = { home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', bots: '<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M12 8V4M9 13h.01M15 13h.01"/>', bot: '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/>', more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>' };
const ico = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
const S = { me: null, timer: null };

async function api(p, method = 'GET', body) {
  const r = await fetch(`/api${p}`, { method, headers: method === 'GET' || method === 'DELETE' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = '/'; throw new Error('Sesión vencida'); }
  if (!r.ok) throw new Error(j.error || 'Error');
  return j;
}
function toast(m, err) { const t = document.createElement('div'); t.className = `toast cut${err ? ' err' : ''}`; t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 3200); }
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
const readFile = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
const ago = (ms) => { const m = Math.floor(ms / 60000); return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`; };
const ST = { online: 'En línea', pairing: 'Esperando código', connecting: 'Conectando', offline: 'Reconectando', idle: 'Sin vincular' };
const pill = (b) => `<span class="pill ${b.status}"><i></i>${ST[b.status] || b.status}</span>`;

function applyTheme() {
  const u = S.me.user; const t = u.theme || {}; const r = document.documentElement;
  r.dataset.theme = t.preset || 'shark';
  if (t.accent) r.style.setProperty('--acc', t.accent); else r.style.removeProperty('--acc');
  document.body.classList.toggle('hasbg', !!u.bg);
  if (u.bg) document.body.style.setProperty('--bgimg', `url(${u.bg})`);
  S.brand = t.appName || 'SHARKNEX';
}
const brandHtml = () => { const n = S.brand; const k = Math.ceil(n.length / 2); return `<span class="brandbox"><img class="logo" src="/logo.svg" alt=""><span class="brand">${esc(n.slice(0, k))}<em>${esc(n.slice(k))}</em></span></span>`; };

const NAV = [['inicio', 'Inicio', 'home'], ['vincular', 'Vincular', 'link'], ['subbots', 'Sub bots', 'bots'], ['bot', 'Tu bot', 'bot']];
const MORE = [['ia', 'Hablar con IA', 'bot'], ['ellen', 'Prompt de Ellen', 'cog'], ['perfil', 'Perfil', 'user'], ['config', 'Configuración', 'cog'], ['info', 'Info', 'info']];
function nav(cur) {
  const a = (l, x) => l.map(([k, t, i]) => `<a href="#/${k}" class="${cur === k ? 'on' : ''}">${ico(i)}${t}</a>`).join('');
  $('side').innerHTML = `${brandHtml()}${a(NAV)}${a(MORE)}`;
  $('tabs').innerHTML = a(NAV) + `<a href="#/mas" class="${['mas', 'perfil', 'config', 'info'].includes(cur) ? 'on' : ''}">${ico('more')}Más</a>`;
}

const V = {};
V.inicio = async () => {
  const o = await api('/overview'); const m = o.main; const on = m?.status === 'online';
  return `<section class="hero card hi cut"><img src="/banner.jpg" alt=""><div>${m ? pill(m) : ''}<h1>${on ? 'Ellen Joe está de guardia' : 'El bot principal está descansando'}</h1><p class="mu">Bot de WhatsApp con IA, descargas, stickers, economía, gacha y anime.</p><a class="btn cut mt" href="#/vincular">Vincular un número</a></div></section>
  <div class="grid g3 mt"><div class="card cut stat"><b>${o.online}</b><span>Bots en línea</span></div><div class="card cut stat"><b>${o.subs}/${o.maxSub}</b><span>Sub bots del servidor</span></div><div class="card cut stat"><b>${o.mine}</b><span>Tus sub bots</span></div><div class="card cut stat"><b>${o.commands}</b><span>Comandos</span></div></div>
  <div class="card cut mt"><h3>Cómo empezar</h3><div class="step"><b>1</b><span>Ve a Vincular, escribe tu número y copia el código <b class="fd">${esc(S.me.pairing)}</b>.</span></div><div class="step"><b>2</b><span>En WhatsApp abre Dispositivos vinculados, elige vincular con número de teléfono y pega el código.</span></div><div class="step"><b>3</b><span>En Tu bot cambia el banner, el nombre y el prefijo. Luego escribe <b>menu</b> en cualquier chat.</span></div></div>`;
};

V.ia = () => `<h2 class="fd">Hablar con Ellen</h2><p class="mu sm">Conversación privada con Ellen Joe desde la web.</p>
  <div class="card cut mt" id="chat" style="min-height:300px;max-height:60vh;overflow:auto"></div>
  <form id="cf" class="row mt"><input id="cin" type="text" maxlength="1500" placeholder="Escribe un mensaje..." class="grow"><button class="btn cut" type="submit" id="csend">Enviar</button></form>`;
V.ia.after = () => {
  const box = $('chat'); const add = (who, t) => { const d = document.createElement('div'); d.className = 'mt'; d.innerHTML = `<b class="fd ${who === 'tú' ? '' : 'ok'}">${who}</b><div style="white-space:pre-wrap">${esc(t)}</div>`; box.append(d); box.scrollTop = box.scrollHeight; };
  $('cf').onsubmit = async (ev) => {
    ev.preventDefault(); const t = $('cin').value.trim(); if (!t) return;
    $('cin').value = ''; add('tú', t); $('csend').disabled = true;
    try { const r = await api('/ai', 'POST', { text: t }); add('Ellen', r.reply); } catch (e) { toast(e.message, true); }
    $('csend').disabled = false; $('cin').focus();
  };
};

V.ellen = async () => {
  if (S.me.user.role !== 'admin') return '<h2 class="fd">Prompt de Ellen</h2><p class="mu mt">Solo el admin puede editar el prompt.</p>';
  const { prompt } = await api('/ellen');
  return `<h2 class="fd">Prompt de Ellen</h2><p class="mu sm">Cambia la personalidad de Ellen. Se aplica a los nuevos mensajes.</p>
  <div class="card cut mt"><textarea id="ep" rows="18" style="width:100%;background:var(--s2);color:var(--tx);border:1px solid var(--line);padding:12px;font:500 14px/1.5 ui-monospace,Menlo,monospace">${esc(prompt)}</textarea>
  <div class="row mt"><button class="btn cut" data-act="saveellen">Guardar prompt</button><button class="btn ghost cut" data-act="resetellen">Restaurar original</button></div></div>`;
};

V.mas = () => `<h2 class="fd">Más</h2><div class="grid mt">${MORE.map(([k, t, i]) => `<a class="card cut row" style="text-decoration:none;color:inherit" href="#/${k}">${ico(i)}<span class="fd">${t}</span></a>`).join('')}</div>`;

V.vincular = async () => {
  const { bots } = await api('/bots'); const admin = S.me.user.role === 'admin';
  const main = bots.find((b) => b.type === 'main');
  const opts = (admin && main && !main.linked ? `<option value="${main.id}">Bot principal (${esc(main.name)})</option>` : '') + '<option value="new">Nuevo sub bot</option>';
  return `<h2 class="fd">Vincular un número</h2><p class="mu">Se usa el código fijo de SHARKNEX. El número queda enlazado como dispositivo.</p>
  <div class="card cut mt" id="vbox"><label for="vt">Qué vas a vincular</label><select id="vt">${opts}</select>
  <div id="vn"><label for="vname">Nombre del bot</label><input id="vname" type="text" maxlength="24" value="ELLEN JOE"></div>
  <label for="vnum">Número con código de país, sin + ni espacios</label><input id="vnum" type="tel" inputmode="numeric" placeholder="584228157928">
  <button class="btn cut mt" data-act="pair">Generar código</button></div><div id="vres"></div>`;
};
V.vincular.after = () => { const t = $('vt'); const sync = () => { $('vn').hidden = t.value !== 'new'; }; t.onchange = sync; sync(); };

V.subbots = async () => {
  const { bots } = await api('/bots'); const o = await api('/overview'); const admin = S.me.user.role === 'admin';
  return `<div class="top"><h2 class="fd">Sub bots</h2><span class="mu sm">${o.subs}/${o.maxSub} en el servidor</span></div>
  <div class="card cut list">${bots.length ? bots.map((b) => `<div><div><b class="fd">${esc(b.name)}</b> ${pill(b)}<br><span class="mu sm">${b.number ? `+${esc(b.number)}` : 'sin número'}${admin ? ` · ${esc(b.ownerName)}` : ''} · prefijos ${esc(b.prefixes.join(' '))}</span></div>
  <div class="row"><a class="btn sm ghost" href="#/bot/${b.id}">Personalizar</a>${b.linked ? `<button class="btn sm ghost" data-act="restart" data-id="${b.id}">Reiniciar</button>` : `<a class="btn sm" href="#/vincular">Vincular</a>`}${b.type === 'sub' ? `<button class="btn sm danger" data-act="del" data-id="${b.id}">Eliminar</button>` : ''}</div></div>`).join('') : '<p class="mu">Aún no tienes bots. Crea uno en Vincular.</p>'}</div>`;
};

V.bot = async (id) => {
  const { bots } = await api('/bots');
  const b = bots.find((x) => x.id === id) || bots.find((x) => x.owner === S.me.user.id && x.type === 'sub') || bots.find((x) => x.type === 'main');
  if (!b) return '<h2 class="fd">Tu bot</h2><div class="card cut mt"><p class="mu">Todavía no tienes un bot.</p><a class="btn cut mt" href="#/vincular">Vincular un número</a></div>';
  const pv = await api(`/bots/${b.id}/preview`);
  const PF = ['/', '.', '#', '!', 'none'];
  return `<div class="top"><h2 class="fd">Tu bot</h2>${pill(b)}</div>
  ${bots.length > 1 ? `<label for="bsel">Bot</label><select id="bsel">${bots.map((x) => `<option value="${x.id}" ${x.id === b.id ? 'selected' : ''}>${esc(x.name)} ${x.number ? `(+${esc(x.number)})` : ''}</option>`).join('')}</select>` : ''}
  <div class="grid g2 mt"><div class="card cut"><h3>Banner del menú</h3><img class="banner mt" id="bimg" src="${b.banner || '/banner.jpg'}" alt="Banner actual"><div class="row mt"><label class="btn sm ghost" style="margin:0;cursor:pointer;color:var(--tx)">Cambiar<input id="bfile" type="file" accept="image/*" hidden></label>${b.banner ? '<button class="btn sm danger" data-act="nobanner">Quitar</button>' : ''}</div></div>
  <div class="card cut"><h3>Ajustes</h3><label for="bname">Nombre en el menú</label><input id="bname" type="text" maxlength="24" value="${esc(b.name)}">
  <label>Prefijos (puedes elegir varios)</label><div class="chips" id="pf">${PF.map((p) => `<button type="button" class="chip ${b.prefixes.includes(p) ? 'on' : ''}" data-p="${esc(p)}">${esc(p)}</button>`).join('')}</div><p class="mu sm" style="margin-top:6px">none significa sin prefijo. En un número personal puede activarse en chats normales.</p>
  <label for="bmode">Modo</label><select id="bmode"><option value="public" ${b.mode === 'public' ? 'selected' : ''}>public: responde a todos</option><option value="private" ${b.mode === 'private' ? 'selected' : ''}>private: solo tú</option></select>
  <button class="btn cut mt" data-act="savebot" data-id="${b.id}">Guardar cambios</button></div></div>
  <div class="card cut mt"><h3>Así se verá el menú</h3><pre class="menu mt">${esc(pv.text)}</pre></div>`;
};
V.bot.after = () => {
  const s = $('bsel'); if (s) s.onchange = () => { location.hash = `#/bot/${s.value}`; };
  document.querySelectorAll('#pf .chip').forEach((c) => { c.onclick = () => c.classList.toggle('on'); });
  const f = $('bfile'); const id = location.hash.split('/')[2] || document.querySelector('[data-act=savebot]')?.dataset.id;
  if (f) f.onchange = guard(async () => { if (!f.files[0]) return; await api(`/bots/${id}/banner`, 'POST', { image: await readFile(f.files[0]) }); toast('Banner actualizado'); route(); });
};

V.perfil = () => { const u = S.me.user; return `<h2 class="fd">Perfil</h2><div class="card cut mt"><p class="mu">Usuario</p><p class="fd" style="font-size:20px">${esc(u.username)} · ${u.role === 'admin' ? 'admin' : 'miembro'}</p><label for="pn">Nombre para mostrar</label><input id="pn" type="text" maxlength="24" value="${esc(u.name)}"><button class="btn cut mt" data-act="saveprof">Guardar</button></div>
<div class="card cut mt"><h3>Cambiar contraseña</h3><label for="po">Actual</label><input id="po" type="password" autocomplete="current-password"><label for="pnw">Nueva (mínimo 6)</label><input id="pnw" type="password" autocomplete="new-password"><div class="row mt"><button class="btn cut" data-act="savepass">Actualizar</button><button class="btn ghost cut" data-act="logout">Cerrar sesión</button></div></div>`; };

const THEMES = [['shark', '#8b5cf6', '#ff2e63'], ['ice', '#38bdf8', '#a5f3fc'], ['blood', '#ff2e63', '#ff8a5c'], ['mint', '#34d399', '#a3e635'], ['gold', '#f5b84a', '#ff7a3d'], ['mono', '#e8e6ef', '#8d8aa0']];
V.config = async () => {
  const u = S.me.user; const t = u.theme || {}; let adm = '';
  if (u.role === 'admin') {
    const { users } = await api('/admin/users');
    adm = `<div class="card cut mt"><h3>Administración</h3><div class="row mt"><label style="margin:0">Registro de nuevos usuarios</label><button class="btn sm ${S.me.registration ? '' : 'ghost'}" data-act="reg">${S.me.registration ? 'Abierto' : 'Cerrado'}</button></div><div class="list mt">${users.map((x) => `<div><span><b>${esc(x.name)}</b> <span class="mu sm">@${esc(x.username)} · ${x.bots} bot(s)</span></span>${x.role === 'admin' ? '<span class="mu sm">admin</span>' : `<button class="btn sm danger" data-act="deluser" data-id="${x.id}">Eliminar</button>`}</div>`).join('')}</div></div>`;
  }
  return `<h2 class="fd">Configuración</h2><div class="card cut mt"><h3>Apariencia</h3><label>Tema</label><div class="row">${THEMES.map(([k, a, b]) => `<button class="sw cut ${(t.preset || 'shark') === k && !t.accent ? 'on' : ''}" style="--a:${a};--b:${b}" data-act="theme" data-k="${k}" aria-label="Tema ${k}"></button>`).join('')}</div>
  <label for="cacc">Color de acento propio</label><input id="cacc" type="color" value="${t.accent || '#8b5cf6'}" style="width:70px;height:44px;border:0;background:none"><label for="capp">Nombre del panel</label><input id="capp" type="text" maxlength="20" value="${esc(t.appName || 'SHARKNEX')}">
  <div class="row mt"><button class="btn cut" data-act="savetheme">Guardar apariencia</button><label class="btn ghost cut" style="margin:0;cursor:pointer;color:var(--tx)">Fondo propio<input id="cbg" type="file" accept="image/*" hidden></label>${u.bg ? '<button class="btn danger cut" data-act="nobg">Quitar fondo</button>' : ''}</div></div>${adm}`;
};
V.config.after = () => { const f = $('cbg'); f.onchange = guard(async () => { await api('/me/background', 'POST', { image: await readFile(f.files[0]) }); await loadMe(); toast('Fondo aplicado'); route(); }); };

V.info = async () => {
  const { cats, commands } = await api('/commands'); const me = S.me;
  return `<h2 class="fd">Info</h2><div class="grid g2 mt"><div class="card cut"><h3>Creador</h3><p class="mt">${esc(me.owner.name)} · ${esc(me.owner.number)}</p><div class="row mt"><a class="btn sm cut" href="${me.owner.wa}" target="_blank" rel="noopener">Escribir por WhatsApp</a><a class="btn sm ghost cut" href="${me.channel}" target="_blank" rel="noopener">Canal</a></div></div>
  <div class="card cut"><h3>Código de vinculación</h3><p class="code cut mt">${esc(me.pairing)}</p></div></div>
  <div class="card cut mt"><h3>Comandos (${commands.length})</h3>${cats.map((c) => `<details class="mt"><summary class="fd" style="cursor:pointer">${esc(c.label)} · ${commands.filter((x) => x.cat === c.id).length}</summary><div class="list">${commands.filter((x) => x.cat === c.id).map((x) => `<div><span><b>${esc(x.name)}</b> <span class="mu sm">${esc(x.usage)}</span><br><span class="mu sm">${esc(x.desc)}</span></span></div>`).join('')}</div></details>`).join('')}</div>`;
};

// ───── acciones ─────
const A = {
  pair: async () => {
    const t = $('vt').value; const num = $('vnum').value.trim();
    if (!num) throw new Error('Escribe el número.');
    $('vres').innerHTML = '<div class="card cut mt mu">Pidiendo el código a WhatsApp...</div>';
    let id = t;
    if (t === 'new') id = (await api('/bots', 'POST', { name: $('vname').value })).bot.id;
    const r = await api(`/bots/${id}/pair`, 'POST', { number: num });
    $('vres').innerHTML = `<div class="card hi cut mt"><p class="mu">Escribe este código en WhatsApp</p><div class="code cut mt">${esc(r.code)}</div><div class="step mt"><b>1</b><span>Abre WhatsApp y entra a Dispositivos vinculados.</span></div><div class="step"><b>2</b><span>Toca Vincular un dispositivo y luego Vincular con número de teléfono.</span></div><div class="step"><b>3</b><span>Escribe el código. Esta pantalla avisará cuando conecte.</span></div><p id="vst" class="mu sm mt">Esperando...</p></div>`;
    clearInterval(S.timer);
    S.timer = setInterval(async () => {
      try {
        const { bot } = await api(`/bots/${id}`);
        if (bot.status === 'online') { clearInterval(S.timer); $('vres').innerHTML = `<div class="card hi cut mt"><h3 class="ok">Bot vinculado</h3><p class="mu">+${esc(bot.number)} ya responde. Escribe menu en WhatsApp.</p><a class="btn cut mt" href="#/bot/${id}">Personalizar</a></div>`; }
        else if (bot.status === 'idle') { clearInterval(S.timer); $('vst').innerHTML = `<span class="err">${esc(bot.error || 'El código venció.')}</span>`; }
      } catch { /* sigue */ }
    }, 2500);
  },
  restart: async (el) => { await api(`/bots/${el.dataset.id}/restart`, 'POST'); toast('Reiniciando'); route(); },
  del: async (el) => { if (!confirm('¿Eliminar este bot y cerrar su sesión?')) return; await api(`/bots/${el.dataset.id}`, 'DELETE'); route(); },
  nobanner: async () => { await api(`/bots/${document.querySelector('[data-act=savebot]').dataset.id}/banner`, 'DELETE'); route(); },
  savebot: async (el) => {
    const prefixes = [...document.querySelectorAll('#pf .chip.on')].map((c) => c.dataset.p);
    await api(`/bots/${el.dataset.id}`, 'PATCH', { name: $('bname').value, prefixes, mode: $('bmode').value }); toast('Guardado'); route();
  },
  saveprof: async () => { await api('/me', 'PATCH', { name: $('pn').value }); await loadMe(); toast('Perfil guardado'); },
  savepass: async () => { await api('/me/password', 'POST', { old: $('po').value, password: $('pnw').value }); toast('Contraseña actualizada'); $('po').value = $('pnw').value = ''; },
  logout: async () => { await api('/auth/logout', 'POST'); location.href = '/'; },
  theme: async (el) => { await api('/me', 'PATCH', { theme: { preset: el.dataset.k, appName: S.me.user.theme?.appName } }); await loadMe(); route(); },
  savetheme: async () => { const acc = $('cacc').value; const cur = S.me.user.theme || {}; await api('/me', 'PATCH', { theme: { preset: cur.preset || 'shark', accent: acc !== '#8b5cf6' || cur.accent ? acc : undefined, appName: $('capp').value } }); await loadMe(); toast('Apariencia guardada'); route(); },
  nobg: async () => { await api('/me/background', 'DELETE'); await loadMe(); route(); },
  reg: async () => { const r = await api('/admin/settings', 'PATCH', { registration: !S.me.registration }); S.me.registration = r.registration; route(); },
  deluser: async (el) => { if (!confirm('¿Eliminar este usuario y sus bots?')) return; await api(`/admin/users/${el.dataset.id}`, 'DELETE'); route(); },
};
A.saveellen = async () => { await api('/ellen', 'PUT', { prompt: $('ep').value }); toast('Prompt guardado'); };
A.resetellen = async () => { if (!confirm('¿Restaurar el prompt original?')) return; const { original } = await api('/ellen'); await api('/ellen', 'PUT', { prompt: original }); route(); };
document.addEventListener('click', (ev) => { const el = ev.target.closest('[data-act]'); if (el && A[el.dataset.act]) guard(A[el.dataset.act])(el); });

async function loadMe() { S.me = await api('/me'); applyTheme(); }
async function route() {
  clearInterval(S.timer);
  const [, k = 'inicio', arg] = location.hash.split('/');
  const view = V[k] ? k : 'inicio';
  nav(view === 'mas' ? 'mas' : view);
  const m = $('main'); m.innerHTML = '<p class="mu">Cargando...</p>';
  try { m.innerHTML = await V[view](arg); V[view].after?.(); window.scrollTo(0, 0); } catch (e) { m.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}
window.addEventListener('hashchange', route);
loadMe().then(route).catch((e) => { document.body.textContent = e.message; });
