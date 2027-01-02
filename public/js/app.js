const $ = (i) => document.getElementById(i);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IC = { spark: '<path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/>', home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', bots: '<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M12 8V4M9 13h.01M15 13h.01"/>', bot: '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/>', more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>' };
const ico = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
const S = { me: null, timer: null };

async function api(p, method = 'GET', body) {
  const tk = localStorage.getItem('sxTok');
  const auth = tk ? { authorization: `Bearer ${tk}` } : {};
  const r = await fetch(`${window.SX_API}/api${p}`, { method, headers: { ...auth, ...(method === 'GET' || method === 'DELETE' ? {} : { 'content-type': 'application/json' }) }, body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(body || {}) });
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
const brandHtml = () => { const n = S.brand; const k = Math.ceil(n.length / 2); return `<span class="brandbox"><img class="logo" src="/logo.webp" alt="" width="46" height="46"><span class="brand">${esc(n.slice(0, k))}<em>${esc(n.slice(k))}</em></span></span>`; };

const NAV = [['inicio', 'Inicio', 'home'], ['vincular', 'Vincular', 'link'], ['ellen', 'Ellen', 'spark'], ['subbots', 'Sub bots', 'bot'], ['bot', 'Tu bot', 'bot']];
const MORE = [['ia', 'IA del creador', 'spark'], ['shark', 'SHARK (IA)', 'spark'], ['perfil', 'Perfil', 'user'], ['config', 'Configuración', 'cog'], ['info', 'Info', 'info']];
function nav(cur) {
  const a = (l, x) => l.map(([k, t, i]) => `<a href="#/${k}" class="${cur === k ? 'on' : ''}">${ico(i)}${t}</a>`).join('');
  $('side').innerHTML = `${brandHtml()}${a(NAV)}${a(MORE)}`;
  $('tabs').innerHTML = a(NAV) + `<a href="#/mas" class="${['mas', 'perfil', 'config', 'info'].includes(cur) ? 'on' : ''}">${ico('more')}Más</a>`;
}

const V = {};
V.inicio = async () => {
  const o = await api('/overview'); const m = o.main; const on = m?.status === 'online';
  const who = (S.me.user.name || '').split(' ')[0];
  return `<section class="hero card hi"><img class="hl" src="/logo.webp" alt="" width="300" height="300"><div>${m ? pill(m) : ''}<h1 class="glow">Hola, ${esc(who)}</h1><p class="mu">${on ? 'Ellen Joe está de guardia.' : 'Vincula tu número y pon a trabajar a tu bot.'}</p><div class="row mt"><a class="btn" href="#/vincular">Vincular un número</a><a class="btn ghost" href="#/ellen">Hablar con Ellen</a></div></div></section>
  <div class="grid g3 mt"><div class="card stat"><b>${o.online}</b><span>Bots en línea</span></div><div class="card stat"><b>${o.subs}</b><span>${S.me.user.role === 'admin' ? `Sub bots (máx. ${o.maxSub})` : 'Tus sub bots'}</span></div><div class="card stat"><b>${o.mine}</b><span>Tus bots</span></div><div class="card stat"><b>${o.commands}</b><span>Comandos</span></div></div>
  <div class="card mt"><h3>Cómo empezar</h3><div class="step"><b>1</b><span>Entra a <a href="#/vincular">Vincular</a>, escribe tu número y copia el código <b class="fd">${esc(S.me.pairing)}</b>.</span></div><div class="step"><b>2</b><span>En WhatsApp abre Dispositivos vinculados, vincular con número de teléfono y pega el código.</span></div><div class="step"><b>3</b><span>En <a href="#/bot">Tu bot</a> cambia el banner, el nombre y el prefijo. Luego escribe <b>.menu</b> en cualquier chat.</span></div></div>`;
};

const chatHist = [];
V.ellen = async () => {
  const adm = S.me.user.role === 'admin';
  const pr = adm ? await api('/ellen').catch(() => ({ prompt: '' })) : null;
  return `<div class="card hi"><div class="ellen-head"><img class="avatar" src="/banner.jpg" alt="Ellen Joe" width="58" height="58"><div><h2 class="glow">Ellen Joe</h2><span class="mu sm">Asistente de IA de SHARKNEX</span></div></div>
  <div class="chatbox mt" id="chat" aria-live="polite"></div>
  <div class="chips mt" id="sug"><button class="chip" data-s="¿Qué puedes hacer?">¿Qué puedes hacer?</button><button class="chip" data-s="Cuéntame un chiste corto">Un chiste</button><button class="chip" data-s="Ayúdame a escribir un mensaje de bienvenida para mi grupo">Bienvenida de grupo</button></div>
  <form id="cf" class="row mt"><input id="cin" type="text" maxlength="1500" placeholder="Escríbele a Ellen..." class="grow" autocomplete="off"><button class="btn" type="submit" id="csend">Enviar</button></form></div>
  ${adm ? `<div class="card mt"><h3>Personalidad de Ellen (prompt)</h3><p class="mu sm">Cambia cómo habla y se comporta. Se aplica al bot de WhatsApp y a este chat.</p><textarea id="ep" rows="14" class="mt" style="width:100%;font:500 13px/1.5 ui-monospace,Menlo,monospace">${esc(pr.prompt)}</textarea><div class="row mt"><button class="btn" data-act="saveellen">Guardar prompt</button><button class="btn ghost" data-act="resetellen">Restaurar original</button></div></div>` : ''}`;
};
V.ellen.after = () => {
  const box = $('chat');
  const add = (cls, t) => { const d = document.createElement('div'); d.className = `bub ${cls}`; d.textContent = t; box.append(d); box.scrollTop = box.scrollHeight; };
  if (!chatHist.length) add('', 'Hola. Soy Ellen. Dime qué necesitas... y que sea rápido.');
  else chatHist.forEach((h) => add(h.r === 'u' ? 'me' : '', h.t));
  const send = async (t) => {
    if (!t) return;
    $('cin').value = ''; add('me', t);
    const typ = document.createElement('div'); typ.className = 'bub typing'; typ.innerHTML = '<i></i><i></i><i></i>'; box.append(typ); box.scrollTop = box.scrollHeight; $('csend').disabled = true;
    try { const r = await api('/ai', 'POST', { text: t, history: chatHist }); typ.remove(); add('', r.reply); chatHist.push({ r: 'u', t }, { r: 'm', t: r.reply }); }
    catch (e) { typ.remove(); toast(e.message, true); }
    $('csend').disabled = false; $('cin').focus();
  };
  $('cf').onsubmit = (ev) => { ev.preventDefault(); send($('cin').value.trim()); };
  document.querySelectorAll('#sug .chip').forEach((c) => { c.onclick = () => send(c.dataset.s); });
};

V.ia = async () => {
  const x = await api('/admin/ai');
  const mm = await api('/admin/models');
  const op = (v, cur) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${v === 'shark' ? 'SHARK' : v === 'ellen' ? 'Ellen' : 'Apagado'}</option>`;
  const cur = mm.current || {};
  const mop = (c) => `<option value="" ${!c ? 'selected' : ''}>Automático</option>` + mm.list.map((m) => `<option value="${m}" ${c === m ? 'selected' : ''}>${m}</option>`).join('');
  return `<div class="card hi"><h2 class="glow">IA del creador</h2><p class="mu sm">Elige quién te responde en privado al bot principal (a cualquier hora) y quién te escribe cada día.</p>
  <label for="iap">Privado (bot principal)</label><select id="iap">${op('shark', x.privAI)}${op('ellen', x.privAI)}${op('off', x.privAI)}</select>
  <label for="iad">Mensaje diario a tu número</label><select id="iad">${op('shark', x.daily.ai)}${op('ellen', x.daily.ai)}${op('off', x.daily.ai)}</select>
  <button class="btn cut mt" data-act="saveia">Guardar</button></div>
  <div class="card hi"><h2 class="glow">Modelo de cada IA</h2><p class="mu sm">Elige el modelo que usa cada IA. Automático usa el de siempre.</p>
  <label for="mS">SHARK</label><select id="mS">${mop(cur.shark)}</select>
  <label for="mE">Ellen</label><select id="mE">${mop(cur.ellen)}</select>
  <label for="mG">Gemini (.gemini / .ia)</label><select id="mG">${mop(cur.gemini)}</select>
  <button class="btn cut mt" data-act="savemodels">Guardar modelos</button></div>`;
};
const sharkHist = [];
V.shark = async () => {
  const adm = S.me.user.role === 'admin';
  const pr = adm ? await api('/shark/prompt').catch(() => ({ prompt: '' })) : null;
  return `<div class="card hi"><div class="ellen-head"><img class="avatar" src="/shark.jpg" alt="SHARK" width="58" height="58" style="object-fit:cover;border-radius:50%"><div><h2 class="glow">SHARK</h2><span class="mu sm">IA técnica de SHARKNEX: sabe cómo funciona el bot</span></div></div>
  <div class="chatbox mt" id="schat" aria-live="polite"></div>
  <form id="scf" class="row mt"><input id="scin" type="text" maxlength="1500" placeholder="Pregúntale a SHARK..." class="grow" autocomplete="off"><button class="btn" type="submit" id="scsend">Enviar</button></form></div>
  ${adm ? `<div class="card mt"><h3>Prompt de SHARK</h3><p class="mu sm">Tú decides cómo habla y qué hace SHARK. Se aplica al chat de la web y al comando .shark.</p><textarea id="sp" rows="14" class="mt" style="width:100%;font:500 13px/1.5 ui-monospace,Menlo,monospace">${esc(pr.prompt)}</textarea><div class="row mt"><button class="btn" data-act="savesharkp">Guardar prompt</button><button class="btn ghost" data-act="resetsharkp">Restaurar original</button></div></div>` : ''}`;
};
V.shark.after = () => {
  const box = $('schat');
  const add = (cls, t) => { const d = document.createElement('div'); d.className = `bub ${cls}`; d.textContent = t; box.append(d); box.scrollTop = box.scrollHeight; };
  if (!sharkHist.length) add('', 'SHARK en línea. Pregunta sobre SHARKNEX.');
  else sharkHist.forEach((h) => add(h.r === 'u' ? 'me' : '', h.t));
  const send = async (t) => {
    if (!t) return;
    $('scin').value = ''; add('me', t);
    const typ = document.createElement('div'); typ.className = 'bub typing'; typ.innerHTML = '<i></i><i></i><i></i>'; box.append(typ); box.scrollTop = box.scrollHeight; $('scsend').disabled = true;
    try { const r = await api('/shark', 'POST', { text: t, history: sharkHist }); typ.remove(); add('', r.reply); sharkHist.push({ r: 'u', t }, { r: 'm', t: r.reply }); }
    catch (e) { typ.remove(); toast(e.message, true); }
    $('scsend').disabled = false; $('scin').focus();
  };
  $('scf').onsubmit = (ev) => { ev.preventDefault(); send($('scin').value.trim()); };
};

V.mas = () => `<h2 class="fd">Más</h2><div class="grid mt">${MORE.map(([k, t, i]) => `<a class="card cut row" style="text-decoration:none;color:inherit" href="#/${k}">${ico(i)}<span class="fd">${t}</span></a>`).join('')}</div>`;

V.vincular = async () => {
  const { bots } = await api('/bots'); const admin = S.me.user.role === 'admin';
  const main = bots.find((b) => b.type === 'main');
  const opts = (admin && main && !main.linked ? `<option value="${main.id}">Bot principal (${esc(main.name)})</option>` : '') + '<option value="new">Nuevo sub bot</option>';
  return `<section class="vhero card hi"><div class="vring" aria-hidden="true"><span></span><span></span><span></span><i></i></div>
  <div><h2 class="fd glow">Vincula tu número</h2><p class="mu">Conecta tu WhatsApp en un minuto, sin contraseña: solo escribes un código.</p></div></section>
  <div class="card cut mt vbox"><label for="vt">Qué vas a vincular</label><select id="vt">${opts}</select>
  <div id="vn"><label for="vname">Nombre del bot</label><input id="vname" type="text" maxlength="24" value="ELLEN JOE"></div>
  <label for="vnum">Número con código de país, sin + ni espacios</label><input id="vnum" type="tel" inputmode="numeric" placeholder="584228157928">
  <button class="btn cut mt" data-act="pair">Generar código</button></div><div id="vres"></div>`;
};
V.vincular.after = () => { const t = $('vt'); const sync = () => { $('vn').hidden = t.value !== 'new'; }; t.onchange = sync; sync(); };
V.vincular.after = () => { const t = $('vt'); const sync = () => { $('vn').hidden = t.value !== 'new'; }; t.onchange = sync; sync(); };

V.subbots = async () => {
  const { bots } = await api('/bots'); const o = await api('/overview'); const admin = S.me.user.role === 'admin';
  return `<div class="top"><h2 class="fd">Sub bots</h2><a class="btn sm" href="#/vincular">Vincular un número</a></div>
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
    const t = $('vt').value; const num = $('vnum').value.replace(/\D/g, '');
    if (!num) throw new Error('Escribe el número.');
    $('vres').innerHTML = '<div class="card cut mt vwait"><div class="spin"></div><p class="mu">Pidiendo el código a WhatsApp...</p></div>';
    let id = t;
    if (t === 'new') id = (await api('/bots', 'POST', { name: $('vname').value })).bot.id;
    const r = await api(`/bots/${id}/pair`, 'POST', { number: num });
    const exp = r.expiresAt > 1e12 ? r.expiresAt : Date.now() + 120000;
    const total = Math.max(1000, exp - Date.now());
    $('vres').innerHTML = `<div class="card hi cut mt vcode"><p class="mu">Escribe este código en WhatsApp</p>
      <div class="code cut mt" id="vcode">${esc(r.code)}</div>
      <button class="btn sm cut mt" id="vcopy" onclick="navigator.clipboard.writeText('${esc(r.code).replace(/'/g, '')}').then(()=>{this.textContent='Código copiado'}).catch(()=>{this.textContent='Mantén el código para copiarlo'})">Copiar código</button>
      <div class="vtimer"><div class="vbar"><i id="vbar"></i></div><p class="mu sm">Vence en <b id="vsec">--:--</b></p></div>
      <div class="step mt"><b>1</b><span>Abre WhatsApp → Dispositivos vinculados.</span></div>
      <div class="step"><b>2</b><span>Toca Vincular un dispositivo y escribe el código.</span></div>
      <p class="mu sm mt"><span class="pulse"></span> Esperando que escribas el código...</p></div>`;
    clearInterval(S.timer); clearInterval(S.tick);
    S.tick = setInterval(() => {
      const left = Math.max(0, exp - Date.now());
      if ($('vsec')) $('vsec').textContent = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
      if ($('vbar')) $('vbar').style.width = `${(left / total) * 100}%`;
      if (left <= 0) clearInterval(S.tick);
    }, 500);
    S.timer = setInterval(async () => {
      try {
        const { bot } = await api(`/bots/${id}`);
        if (bot.status === 'online') {
          clearInterval(S.timer); clearInterval(S.tick);
          $('vres').innerHTML = `<div class="card hi cut mt vok"><svg class="check" viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M14 27l8 8 16-17"/></svg><h3 class="ok">Número vinculado</h3><p class="mu">+${esc(bot.number)} ya responde. Escribe menu en WhatsApp.</p><a class="btn cut mt" href="#/bot/${id}">Personalizar</a></div>`;
        } else if (bot.status === 'idle' || Date.now() > exp + 5000) {
          clearInterval(S.timer); clearInterval(S.tick);
          $('vres').innerHTML = `<div class="card cut mt vexp"><h3 class="err">El código venció</h3><p class="mu">${esc(bot.error || 'Genera un código nuevo.')}</p><button class="btn cut mt" data-act="reloadvinc">Generar otro código</button></div>`;
        }
      } catch { /* sigue intentando */ }
    }, 2500);
  },
  reloadvinc: async () => { route(); },
  restart: async (el) => { await api(`/bots/${el.dataset.id}/restart`, 'POST'); toast('Reiniciando'); route(); },
  del: async (el) => { if (!confirm('¿Eliminar este bot y cerrar su sesión?')) return; await api(`/bots/${el.dataset.id}`, 'DELETE'); route(); },
  nobanner: async () => { await api(`/bots/${document.querySelector('[data-act=savebot]').dataset.id}/banner`, 'DELETE'); route(); },
  savebot: async (el) => {
    const prefixes = [...document.querySelectorAll('#pf .chip.on')].map((c) => c.dataset.p);
    await api(`/bots/${el.dataset.id}`, 'PATCH', { name: $('bname').value, prefixes, mode: $('bmode').value }); toast('Guardado'); route();
  },
  saveprof: async () => { await api('/me', 'PATCH', { name: $('pn').value }); await loadMe(); toast('Perfil guardado'); },
  savepass: async () => { await api('/me/password', 'POST', { old: $('po').value, password: $('pnw').value }); toast('Contraseña actualizada'); $('po').value = $('pnw').value = ''; },
  logout: async () => { await api('/auth/logout', 'POST'); localStorage.removeItem('sxTok'); location.href = '/'; },
  theme: async (el) => { await api('/me', 'PATCH', { theme: { preset: el.dataset.k, appName: S.me.user.theme?.appName } }); await loadMe(); route(); },
  savetheme: async () => { const acc = $('cacc').value; const cur = S.me.user.theme || {}; await api('/me', 'PATCH', { theme: { preset: cur.preset || 'shark', accent: acc !== '#8b5cf6' || cur.accent ? acc : undefined, appName: $('capp').value } }); await loadMe(); toast('Apariencia guardada'); route(); },
  nobg: async () => { await api('/me/background', 'DELETE'); await loadMe(); route(); },
  reg: async () => { const r = await api('/admin/settings', 'PATCH', { registration: !S.me.registration }); S.me.registration = r.registration; route(); },
  deluser: async (el) => { if (!confirm('¿Eliminar este usuario y sus bots?')) return; await api(`/admin/users/${el.dataset.id}`, 'DELETE'); route(); },
};
A.saveia = async () => { await api('/admin/ai', 'PUT', { privAI: $('iap').value, daily: $('iad').value }); toast('Guardado'); };
A.savemodels = async () => { await api('/admin/models', 'PUT', { shark: $('mS').value, ellen: $('mE').value, gemini: $('mG').value }); toast('Guardado'); };
A.savesharkp = async () => { await api('/shark/prompt', 'PUT', { prompt: $('sp').value }); toast('Prompt de SHARK guardado'); };
A.resetsharkp = async () => { if (!confirm('¿Restaurar el prompt original de SHARK?')) return; const { original } = await api('/shark/prompt'); await api('/shark/prompt', 'PUT', { prompt: original }); route(); };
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
