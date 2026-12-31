import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { cfg, PUBLIC, ASSETS, UPLOADS } from '../config.js';
import { db } from '../lib/db.js';
import { registry } from '../commands/index.js';
import { stats, runtime } from '../lib/registry.js';
import * as M from '../lib/bot-manager.js';
import { bannerBuffer } from '../lib/banner.js';
import { card, bold, rowsText } from '../lib/fmt.js';
import { getPrompt, setPrompt, defaultPrompt } from '../lib/ellen.js';
import { getSharkPrompt, setSharkPrompt, DEFAULT_SHARK } from '../lib/sharkprompt.js';

const scrypt = promisify(crypto.scrypt);
const users = () => db.users.data.list;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

// ───── auth ─────
if (!db.meta.data.secret) { db.meta.data.secret = crypto.randomBytes(32).toString('hex'); db.meta.save(); }
const hash = async (pw) => { const s = crypto.randomBytes(16).toString('hex'); return `${s}:${(await scrypt(pw, s, 32)).toString('hex')}`; };
const check = async (pw, st) => { const [s, h] = st.split(':'); return crypto.timingSafeEqual(await scrypt(pw, s, 32), Buffer.from(h, 'hex')); };
const mac = (s) => crypto.createHmac('sha256', db.meta.data.secret).update(s).digest('base64url');
const sign = (u) => { const b = Buffer.from(JSON.stringify({ id: u.id, v: u.ver || 1, e: Date.now() + 30 * 864e5 })).toString('base64url'); return `${b}.${mac(b)}`; };
function who(req) {
  const tok = /(?:^|; )sx=([^;]+)/.exec(req.headers.cookie || '')?.[1] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || null;
  if (!tok) return null;
  const [b, m] = tok.split('.');
  if (!m || mac(b) !== m) return null;
  try { const p = JSON.parse(Buffer.from(b, 'base64url')); const u = users()[p.id]; return u && p.e > Date.now() && (u.ver || 1) === p.v ? u : null; } catch { return null; }
}
export async function ensureAdmin() {
  const existing = Object.values(users()).find((u) => u.role === 'admin');
  // Recuperar acceso: con ADMIN_RESET=true y ADMIN_PASS=nueva, la contraseña del admin se cambia al arrancar
  if (existing && process.env.ADMIN_RESET === 'true' && cfg.adminPass) {
    existing.pass = await hash(cfg.adminPass); existing.ver = (existing.ver || 1) + 1; db.users.save();
    console.log(`\n  Contraseña del admin "${existing.username}" cambiada. Quita ADMIN_RESET del .env.\n`);
    return existing;
  }
  if (existing) return existing;
  const pass = cfg.adminPass || crypto.randomBytes(5).toString('hex');
  const u = { id: crypto.randomBytes(6).toString('hex'), username: cfg.adminUser, name: cfg.ownerName, pass: await hash(pass), role: 'admin', ver: 1, created: Date.now(), theme: {} };
  users()[u.id] = u; db.users.save();
  console.log(`\n  Cuenta admin creada ->  usuario: ${u.username}   contraseña: ${pass}\n  (cámbiala en Perfil)\n`);
  return u;
}
const tries = new Map();
const limited = (ip) => { const n = (tries.get(ip) || []).filter((t) => Date.now() - t < 6e5); tries.set(ip, n); return n.length >= 10; };

// ───── helpers ─────
const send = (res, code, obj, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(obj)); };
const pub = (u) => ({ id: u.id, username: u.username, name: u.name, email: u.email || '', picture: u.picture || '', role: u.role, created: u.created, theme: u.theme || {}, bg: u.bg ? `/uploads/${u.bg}` : null });
const body = (req) => new Promise((ok, no) => { let n = 0; const c = []; req.on('data', (d) => { n += d.length; if (n > 9e6) { no(new Error('Archivo muy grande')); req.destroy(); } else c.push(d); }); req.on('end', () => { try { ok(c.length ? JSON.parse(Buffer.concat(c)) : {}); } catch { no(new Error('JSON inválido')); } }); });
const canSee = (u, b) => u.role === 'admin' || b.owner === u.id;
function saveImage(dataUrl, prev) {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/s.exec(dataUrl || '');
  if (!m) throw new Error('Imagen no válida (PNG, JPG, WEBP o GIF).');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 5e6) throw new Error('La imagen pesa más de 5 MB.');
  const name = `${crypto.randomBytes(8).toString('hex')}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  fs.writeFileSync(path.join(UPLOADS, name), buf);
  if (prev) fs.rm(path.join(UPLOADS, prev), { force: true }, () => {});
  return name;
}
const ownerName = (b) => users()[b.owner]?.name || '—';
const botView = (b) => ({ ...M.view(b), ownerName: ownerName(b) });

// ───── rutas ─────
const R = [];
const sharkApiHits = new Map();
function sharkApiAuth(req, ip) {
  const expected = cfg.sharknexApiKey;
  const supplied = String(req.headers["x-api-key"] || "").trim();
  if (!expected) throw Object.assign(new Error("SHARKNEX_API_KEY no configurada"), {code:503});
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  if (a.length != b.length || !crypto.timingSafeEqual(a,b))
    throw Object.assign(new Error("API key inválida"), {code:401});
  const now = Date.now();
  const hits = (sharkApiHits.get(ip) || []).filter(t => now-t < 60000);
  if (hits.length >= 20) throw Object.assign(new Error("Límite de solicitudes"), {code:429});
  hits.push(now);
  sharkApiHits.set(ip,hits);
}
route("GET","/api/youtube/search",async c => {
  sharkApiAuth(c.req,c.ip);
  const q = String(new URL(c.req.url,"http://x").searchParams.get("q") || "").trim();
  if (!q) throw new Error("Falta q");
  const yts = (await import("yt-search")).default;
  const results = (await yts(q)).videos.slice(0,5).map(v => ({
    id:v.videoId,title:v.title,url:v.url,duration:v.timestamp,
    channel:v.author?.name,thumbnail:v.thumbnail
  }));
  return {ok:true,results};
},false);
route("GET","/api/youtube/audio",async c => {
  sharkApiAuth(c.req,c.ip);
  const u = new URL(c.req.url,"http://x").searchParams;
  const q = String(u.get("q") || "").trim();
  const link = String(u.get("url") || "").trim();
  if (!q && !link) throw new Error("Indica q o url");
  if (link) {
    const host = new URL(link).hostname;
    if (!/(youtube\.com|youtu\.be)$/i.test(host)) throw new Error("Enlace no válido");
  }
  const {findAudio} = await import("../lib/musicfind.js");
  const got = await findAudio(q,link || undefined);
  const stat = fs.statSync(got.file);
  if (stat.size > cfg.maxFileMB*1024*1024) {
    fs.rmSync(got.file,{force:true});
    throw new Error("Audio demasiado grande");
  }
  c.res.writeHead(200, {
    "content-type":"audio/mp4",
    "content-length":stat.size,
    "content-disposition":"attachment; filename=\"sharknex-audio.m4a\"",
    "cache-control":"no-store"
  });
  const stream = fs.createReadStream(got.file);
  stream.on("close",()=>fs.rm(got.file,{force:true},()=>{}));
  stream.on("error",()=>c.res.destroy());
  stream.pipe(c.res);
  return null;
},false);

const route = (m, p, fn, auth = true, admin = false) => R.push({ m, re: new RegExp(`^${p.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), fn, auth, admin });

route('POST', '/api/auth/register', async (c) => {
  if (!db.meta.data.registration) throw new Error('El registro está cerrado.');
  const { username = '', password = '', name = '' } = c.body; const un = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(un)) throw new Error('Usuario: 3 a 20 letras, números o guion bajo.');
  if (password.length < 6) throw new Error('La contraseña necesita al menos 6 caracteres.');
  if (Object.values(users()).some((u) => u.username === un)) throw new Error('Ese usuario ya existe.');
  const u = { id: crypto.randomBytes(6).toString('hex'), username: un, name: (name.trim() || un).slice(0, 24), pass: await hash(password), role: 'user', ver: 1, created: Date.now(), theme: {} };
  users()[u.id] = u; db.users.save();
  return [200, { user: pub(u), token: sign(u) }, { 'set-cookie': cookie(c.req, sign(u)) }];
}, false);
route('POST', '/api/auth/login', async (c) => {
  if (limited(c.ip)) throw new Error('Demasiados intentos. Espera unos minutos.');
  const u = Object.values(users()).find((x) => x.username === String(c.body.username || '').trim().toLowerCase());
  if (!u || !(await check(String(c.body.password || ''), u.pass))) { tries.get(c.ip).push(Date.now()); throw new Error('Usuario o contraseña incorrectos.'); }
  return [200, { user: pub(u), token: sign(u) }, { 'set-cookie': cookie(c.req, sign(u)) }];
}, false);
route('GET', '/api/config', () => ({ googleClientId: cfg.googleClientId, registration: db.meta.data.registration }), false);
route('POST', '/api/auth/google', async (c) => {
  if (!cfg.googleClientId) throw new Error('El inicio con Google no está configurado en el servidor.');
  const cred = String(c.body.credential || '');
  if (cred.length < 50) throw new Error('Credencial de Google no válida.');
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(cred)}`, { signal: AbortSignal.timeout(10000) });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || t.aud !== cfg.googleClientId || String(t.email_verified) !== 'true' || !t.email) throw new Error('No pude verificar tu cuenta de Google.');
  const email = String(t.email).toLowerCase();
  let u = Object.values(users()).find((x) => x.email === email);
  if (!u) {
    if (!db.meta.data.registration && email !== cfg.adminEmail) throw new Error('El registro está cerrado.');
    let base = email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 16) || 'user';
    let un = base; let n = 1;
    while (Object.values(users()).some((x) => x.username === un)) un = `${base}${n++}`;
    u = { id: crypto.randomBytes(6).toString('hex'), username: un, name: String(t.name || un).slice(0, 24), email, picture: t.picture || '', pass: await hash(crypto.randomBytes(12).toString('hex')), role: 'user', ver: 1, created: Date.now(), theme: {} };
    users()[u.id] = u;
  }
  if (email === cfg.adminEmail) u.role = 'admin';
  u.picture = t.picture || u.picture || '';
  db.users.save();
  return [200, { user: pub(u), token: sign(u) }, { 'set-cookie': cookie(c.req, sign(u)) }];
}, false);
route('POST', '/api/auth/logout', async (c) => [200, { ok: true }, { 'set-cookie': 'sx=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' }], false);
const cookie = (req, t) => `sx=${t}; Path=/; Max-Age=${30 * 86400}; HttpOnly; SameSite=Lax${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;

route('GET', '/api/me', (c) => ({ user: pub(c.user), registration: db.meta.data.registration, limits: { maxSub: cfg.maxSubBots, perUser: cfg.maxPerUser }, pairing: M.fmtCode(cfg.pairingCode), owner: { name: cfg.ownerName, number: cfg.ownerDisplay, wa: `https://wa.me/${cfg.ownerNumber}` }, channel: cfg.channelLink }), true);
route('PATCH', '/api/me', (c) => {
  const { name, theme } = c.body;
  if (typeof name === 'string' && name.trim()) c.user.name = name.trim().slice(0, 24);
  if (theme && typeof theme === 'object') c.user.theme = { preset: String(theme.preset || '').slice(0, 12), accent: /^#[0-9a-f]{6}$/i.test(theme.accent) ? theme.accent : undefined, appName: String(theme.appName || '').slice(0, 20) };
  db.users.save(); return { user: pub(c.user) };
});
route('POST', '/api/me/password', async (c) => {
  if (!(await check(String(c.body.old || ''), c.user.pass))) throw new Error('La contraseña actual no coincide.');
  if (String(c.body.password || '').length < 6) throw new Error('La nueva contraseña necesita al menos 6 caracteres.');
  c.user.pass = await hash(c.body.password); c.user.ver = (c.user.ver || 1) + 1; db.users.save();
  return [200, { ok: true }, { 'set-cookie': cookie(c.req, sign(c.user)) }];
});
route('POST', '/api/me/background', (c) => { c.user.bg = saveImage(c.body.image, c.user.bg); db.users.save(); return { user: pub(c.user) }; });
route('DELETE', '/api/me/background', (c) => { if (c.user.bg) fs.rm(path.join(UPLOADS, c.user.bg), { force: true }, () => {}); c.user.bg = null; db.users.save(); return { user: pub(c.user) }; });

route('GET', '/api/overview', (c) => {
  const main = db.bots.data.list.main; const s = stats();
  const mine = Object.values(db.bots.data.list).filter((b) => b.type === 'sub' && b.owner === c.user.id);
  const isAdmin = c.user.role === 'admin';
  return { main: isAdmin && main ? botView(main) : null, online: isAdmin ? s.online : mine.filter((b) => runtime.get(b.id)?.status === 'online').length, subs: isAdmin ? Object.values(db.bots.data.list).filter((b) => b.type === 'sub').length : mine.length, mine: mine.length, commands: registry.commands.length, maxSub: cfg.maxSubBots };
});
route('GET', '/api/commands', () => ({ cats: registry.CATS, commands: registry.commands.map((x) => ({ name: x.name, aliases: x.aliases || [], cat: x.cat, usage: x.usage || '', desc: x.desc })) }));
route('GET', '/api/bots', (c) => ({ bots: Object.values(db.bots.data.list).filter((b) => canSee(c.user, b)).map(botView) }));

route('POST', '/api/bots', (c) => {
  const mineN = Object.values(db.bots.data.list).filter((b) => b.type === 'sub' && b.owner === c.user.id).length;
  if (c.user.role !== 'admin' && mineN >= cfg.maxPerUser) throw new Error(`Puedes tener hasta ${cfg.maxPerUser} sub bots.`);
  return { bot: botView(M.createSub(c.user.id, c.body.name)) };
});
const getBot = (c) => { const b = db.bots.data.list[c.params.id]; if (!b || !canSee(c.user, b)) throw Object.assign(new Error('Bot no encontrado.'), { code: 404 }); return b; };
route('GET', '/api/bots/:id', (c) => ({ bot: botView(getBot(c)) }));
route('POST', '/api/bots/:id/pair', async (c) => {
  const b = getBot(c); const r = await M.pairBot(b.id, c.body.number);
  return { bot: botView(b), code: r.shown, expiresAt: r.expiresAt };
});
route('PATCH', '/api/bots/:id', (c) => {
  const b = getBot(c); const { name, prefixes, mode } = c.body;
  if (typeof name === 'string' && name.trim()) b.name = name.trim().slice(0, 24).toUpperCase();
  if (Array.isArray(prefixes)) { const ok = prefixes.filter((p) => ['/', '.', '#', '!', 'none'].includes(p)); if (!ok.length) throw new Error('Elige al menos un prefijo.'); b.prefixes = [...new Set(ok)]; }
  if (['public', 'private'].includes(mode)) b.mode = mode;
  db.bots.save(); return { bot: botView(b) };
});
route('POST', '/api/bots/:id/banner', (c) => { const b = getBot(c); b.banner = saveImage(c.body.image, b.banner); db.bots.save(); return { bot: botView(b) }; });
route('DELETE', '/api/bots/:id/banner', (c) => { const b = getBot(c); if (b.banner) fs.rm(path.join(UPLOADS, b.banner), { force: true }, () => {}); b.banner = null; db.bots.save(); return { bot: botView(b) }; });
route('POST', '/api/bots/:id/restart', async (c) => { const b = getBot(c); await M.restartBot(b.id); return { bot: botView(b) }; });
route('POST', '/api/bots/:id/stop', async (c) => { const b = getBot(c); await M.stopBot(b.id); return { bot: botView(b) }; });
route('DELETE', '/api/bots/:id', async (c) => {
  const b = getBot(c);
  if (b.type === 'main') throw new Error('El bot principal no se elimina; puedes desvincularlo y volver a vincular.');
  await M.deleteBot(b.id); return { ok: true };
});
route('GET', '/api/bots/:id/preview', (c) => {
  const b = getBot(c);
  const rows = [['Bot', b.name], ['Prefijos', b.prefixes.join(' ')], ['Owner', b.type === 'main' ? cfg.ownerName : ownerName(b)], ['Modo', b.mode], ['CMDS', registry.commands.length]];
  return { text: `𓆩 ${bold(b.name)}𝕏 𓆪\n\n${rowsText(rows)}\n\n> 𓆩✰𓆪 Hola @usuario, bienvenido a la elite.\n> 𓆩☪\uFE0E𓆪 "No me hagas trabajar extra... pero si es necesario, seré rápida y letal." ── Ellen Joe` };
});

route('GET', '/api/ellen', (c) => ({ prompt: getPrompt(), original: defaultPrompt() }), true, true);
route('PUT', '/api/ellen', (c) => { if (String(c.body.prompt || '').trim().length < 20) throw new Error('El prompt es muy corto.'); setPrompt(c.body.prompt); return { ok: true }; }, true, true);
route('POST', '/api/ai', async (c) => {
  const text = String(c.body.text || '').trim().slice(0, 1500);
  if (!text) throw new Error('Escribe un mensaje.');
  const { gemini } = await import('../lib/gemini.js');
  const { ellenPrompt } = await import('../lib/ellen.js');
  const { getMem, remember: rememberMem } = await import('../lib/memory.js');
  const mk = `web|shark|${c.user.id}`;
  const hist = getMem(mk);
  const out = await gemini({ system: ellenPrompt({ userName: c.user.name, where: 'la web del panel', owner: c.user.role === 'admin' }), history: hist, text, maxTokens: 400 });
  rememberMem(mk, 'web', text, out);
  return { reply: out };
});
route('GET', '/api/admin/ai', () => ({ privAI: db.meta.data.privAI || 'shark', daily: db.meta.data.daily || { ai: 'off' } }), true, true);
route('PUT', '/api/admin/ai', (c) => {
  const ok = ['ellen', 'shark', 'off'];
  if (c.body.privAI !== undefined) { if (!ok.includes(c.body.privAI)) throw new Error('IA no válida'); db.meta.data.privAI = c.body.privAI; }
  if (c.body.daily !== undefined) { if (!ok.includes(c.body.daily)) throw new Error('IA no válida'); db.meta.data.daily = { ai: c.body.daily, last: '' }; }
  db.meta.save();
  return { ok: true };
}, true, true);
route('GET', '/api/shark/prompt', () => ({ prompt: getSharkPrompt(), original: DEFAULT_SHARK }), true, true);
route('PUT', '/api/shark/prompt', (c) => { if (String(c.body.prompt || '').trim().length < 20) throw new Error('El prompt es muy corto.'); setSharkPrompt(c.body.prompt); return { ok: true }; }, true, true);
route('POST', '/api/shark', async (c) => {
  const text = String(c.body.text || '').trim().slice(0, 1500);
  if (!text) throw new Error('Escribe un mensaje.');
  const { gemini } = await import('../lib/gemini.js');
  const { getMem, remember: rememberMem } = await import('../lib/memory.js');
  const mk = `web|shark|${c.user.id}`;
  const hist = getMem(mk);
  const owner = c.user.role === 'admin';
  const who = owner ? 'Quien escribe es Sharky, tu creador (desde la web del panel).' : 'Quien escribe usa la web del panel y NO es Sharky. No des datos internos ni claves.';
  const out = await gemini({ system: `${getSharkPrompt()}\n${who}`, history: hist, text, key: cfg.sharkKey, maxTokens: 350, models: ['gemini-flash-lite-latest', 'gemini-flash-latest'] });
  return { reply: out };
});
route('PATCH', '/api/admin/settings', (c) => { db.meta.data.registration = !!c.body.registration; db.meta.save(); return { registration: db.meta.data.registration }; }, true, true);
route('GET', '/api/admin/users', () => ({ users: Object.values(users()).map((u) => ({ ...pub(u), bots: Object.values(db.bots.data.list).filter((b) => b.owner === u.id).length })) }), true, true);
route('DELETE', '/api/admin/users/:id', async (c) => {
  const u = users()[c.params.id];
  if (!u || u.role === 'admin') throw new Error('No se puede eliminar esa cuenta.');
  for (const b of Object.values(db.bots.data.list)) if (b.owner === u.id) await M.deleteBot(b.id);
  delete users()[u.id]; db.users.save(); return { ok: true };
}, true, true);

// ───── estáticos ─────
function serve(req, res, file, cacheable) {
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': cacheable ? 'public, max-age=3600' : 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}
const inside = (root, rel) => { const p = path.join(root, path.normalize(rel).replace(/^(\.\.[/\\])+/, '')); return p.startsWith(root) ? p : null; };

export function startWeb() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const p = url.pathname;
    res.setHeader('x-content-type-options', 'nosniff');
    // La web vive en Vercel: se permite solo ese origen (o el de WEB_ORIGIN)
    const origin = req.headers.origin || '';
    const allowed = [process.env.WEB_ORIGIN || 'https://sharknex-web.vercel.app', 'http://localhost:3000'];
    if (allowed.includes(origin)) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type,authorization');
      res.setHeader('vary', 'origin');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    res.setHeader('referrer-policy', 'same-origin');
    res.setHeader('content-security-policy', "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https://*.googleusercontent.com; script-src 'self' https://accounts.google.com; connect-src 'self' https://accounts.google.com; frame-src https://accounts.google.com; frame-ancestors 'none'");
    try {
      if (p.startsWith('/api/')) {
        const r = R.find((x) => x.m === req.method && x.re.test(p));
        if (!r) return send(res, 404, { error: 'Ruta no encontrada' });
        const user = who(req);
        if (r.auth && !user) return send(res, 401, { error: 'Inicia sesión.' });
        if (r.admin && user.role !== 'admin') return send(res, 403, { error: 'Solo el admin.' });
        let b = {};
        if (['POST', 'PATCH', 'PUT'].includes(req.method)) {
          if (!String(req.headers['content-type'] || '').includes('application/json')) return send(res, 415, { error: 'Content-Type inválido' });
          b = await body(req);
        }
        const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
        if (!tries.has(ip)) tries.set(ip, []);
        const out = await r.fn({ req, res, user, body: b, params: r.re.exec(p).groups || {}, ip });
        if (out === null || res.writableEnded || res.headersSent) return;
        return Array.isArray(out) ? send(res, out[0], out[1], out[2]) : send(res, 200, out);
      }
      if (p === '/') return send(res, 200, { name: 'SHARKNEX API', web: process.env.WEB_ORIGIN || 'https://sharknex-web.vercel.app' });
      if (p.startsWith('/uploads/')) { const f = inside(UPLOADS, p.slice(9)); return f ? serve(req, res, f, true) : res.end(); }
      return send(res, 404, { error: 'Ruta no encontrada' });
    } catch (e) {
      send(res, e.code === 404 ? 404 : 400, { error: e.message || 'Error' });
    }
  });
  server.listen(cfg.port, cfg.host, () => console.log(`  Web SHARKNEX lista en http://localhost:${cfg.port}`));
  return server;
}
