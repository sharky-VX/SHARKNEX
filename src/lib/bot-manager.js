import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pino from 'pino';
import { cfg, SESS } from '../config.js';
import { db } from './db.js';
import { runtime } from './registry.js';
import { handleUpsert, handleParticipants } from './handler.js';
import { captureViewOnce } from './viewonce.js';
import { invalidate } from './groups.js';
import { num } from './msg.js';

const logger = pino({ level: 'silent' });
const sessDir = (id) => path.join(SESS, id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cap = (set, n) => { while (set.size > n) set.delete(set.values().next().value); };

export const fmtCode = (c) => String(c || '').replace(/(.{4})(?=.)/g, '$1-');
export const cleanNumber = (n) => String(n || '').replace(/\D/g, '');

export function validateNumber(n) {
  const d = cleanNumber(n);
  if (d.length < 8 || d.length > 15 || d.startsWith('0')) {
    throw new Error('Escribe el número completo con código de país, sin + ni espacios (ej: 584228157928).');
  }
  return d;
}

// ───────── registros ─────────
export function ensureMain(adminId) {
  const list = db.bots.data.list;
  if (!list.main) {
    list.main = { id: 'main', type: 'main', owner: adminId, name: 'ELLEN JOE', number: '', prefixes: ['none'], mode: 'public', banner: null, linked: false, createdAt: Date.now() };
    db.bots.save();
  }
  return list.main;
}

export function createSub(ownerId, name) {
  const subs = Object.values(db.bots.data.list).filter((b) => b.type === 'sub');
  if (subs.length >= cfg.maxSubBots) throw new Error(`Se alcanzó el máximo de ${cfg.maxSubBots} sub bots del servidor.`);
  const id = `sub_${crypto.randomBytes(4).toString('hex')}`;
  const rec = { id, type: 'sub', owner: ownerId, name: (name || 'ELLEN JOE').slice(0, 24).toUpperCase(), number: '', prefixes: ['none'], mode: 'public', banner: null, linked: false, createdAt: Date.now() };
  db.bots.data.list[id] = rec;
  db.bots.save();
  return rec;
}

const hasCreds = (id) => {
  try { return !!JSON.parse(fs.readFileSync(path.join(sessDir(id), 'creds.json'), 'utf8')).me; } catch { return false; }
};

// ───────── conexión ─────────
async function connect(rt, pair) {
  const { WA, makeSock } = await import('./wa.js');
  const rec = rt.rec;
  const { state, saveCreds } = await WA.useMultiFileAuthState(sessDir(rt.id));

  let version;
  try { ({ version } = await WA.fetchLatestBaileysVersion()); } catch { /* usa la versión interna */ }

  const sock = makeSock({
    ...(version ? { version } : {}),
    logger,
    auth: { creds: state.creds, keys: WA.makeCacheableSignalKeyStore(state.keys, logger) },
    browser: WA.Browsers.macOS('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    shouldSyncHistoryMessage: () => false,
    generateHighQualityLinkPreview: false,
    emitOwnEvents: true, // capturar view-once del mismo numero / otro dispositivo
    keepAliveIntervalMs: 25000,
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    getMessage: async (key) => rt.store.get(key.id)?.message,
  });

  // registra lo que el bot envía (para no responderse a sí mismo y para reintentos)
  const orig = sock.sendMessage.bind(sock);
  sock.sendMessage = async (jid, content, opts) => {
    const r = await orig(jid, content, opts);
    if (r?.key?.id) {
      rt.sent.add(r.key.id); cap(rt.sent, 600);
      if (r.message) { rt.store.set(r.key.id, r); if (rt.store.size > 400) rt.store.delete(rt.store.keys().next().value); }
    }
    return r;
  };

  rt.sock = sock;
  rt.pair = pair || null;
  rt.status = 'connecting';

  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('messages.upsert', (ev) => {
    // captura media/view-once al instante (antes del handler de comandos)
    for (const m of ev.messages || []) {
      try {
        if (!m?.key?.id || !m?.message) continue;
        const raw = m.message;
        const hasVO = !!(raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension
          || raw.ephemeralMessage?.message?.viewOnceMessage
          || raw.ephemeralMessage?.message?.viewOnceMessageV2
          || raw.ephemeralMessage?.message?.viewOnceMessageV2Extension);
        const hasMedia = !!(raw.imageMessage || raw.videoMessage || raw.audioMessage || raw.stickerMessage || raw.documentMessage
          || raw.ephemeralMessage?.message?.imageMessage || raw.ephemeralMessage?.message?.videoMessage);
        if (hasVO || hasMedia) {
          try {
            rt.store.set(String(m.key.id), { key: m.key, message: m.message, messageTimestamp: m.messageTimestamp });
            if (rt.store.size > 900) rt.store.delete(rt.store.keys().next().value);
          } catch { /* */ }
          captureViewOnce(rt, m).catch(() => {});
        }
      } catch { /* */ }
    }
    handleUpsert(rt, ev);
  });
  sock.ev.on('group-participants.update', (ev) => { invalidate(ev.id); handleParticipants(rt, ev).catch(() => {}); });
  sock.ev.on('groups.update', (u) => { for (const g of u || []) if (g.id) invalidate(g.id); });
  sock.ev.on('connection.update', (u) => onConnection(rt, sock, u).catch((e) => console.error(`[${rt.id}] conn:`, e.message)));
}

async function requestCode(sock, number) {
  try {
    return await sock.requestPairingCode(number, cfg.pairingCode);
  } catch (e) {
    if (/8|custom|pairing/i.test(e.message) && !/not connected|closed/i.test(e.message)) return sock.requestPairingCode(number);
    throw e;
  }
}

async function onConnection(rt, sock, u) {
  if (rt.sock !== sock) return;
  const { connection, lastDisconnect, qr } = u;
  const rec = rt.rec;

  if (qr && rt.pair && !rt.pair.requested) {
    rt.pair.requested = true;
    try {
      const code = await requestCode(sock, rt.pair.number);
      rt.code = String(code);
      rt.codeAt = Date.now();
      rt.status = 'pairing';
      rt.pair.resolve(rt.code);
      clearTimeout(rt.pairTimer);
      rt.pairTimer = setTimeout(() => { if (rt.status === 'pairing') stopBot(rt.id, 'El código venció. Genera uno nuevo.'); }, 4 * 60 * 1000);
    } catch (e) {
      rt.pair.reject(e);
    }
  }

  if (connection === 'open') {
    clearTimeout(rt.pairTimer);
    rt.status = 'online'; rt.retries = 0; rt.startedAt = Date.now(); rt.code = null; rt.error = null; rt.pair = null;
    const me = sock.user || {};
    rec.number = num(me.id); rec.lid = me.lid ? num(me.lid) : ''; rec.linked = true;
    rt.owners = new Set([cfg.ownerNumber, rec.number, rec.lid].filter(Boolean));
    db.bots.save();
    resolveChannel(sock).catch(() => {});
    if (rt.onLinked) { const f = rt.onLinked; rt.onLinked = null; Promise.resolve().then(f).catch((e) => console.error('[link]', e.message)); }
    console.log(`[${rt.id}] en línea como ${rec.number}`);
  }

  if (connection === 'close') {
    if (rt.stopping || runtime.get(rt.id) !== rt) return;
    const err = lastDisconnect?.error;
    const code = err?.output?.statusCode ?? err?.data?.attrs?.code;
    const registered = !!(sock.authState?.creds?.registered || sock.authState?.creds?.me);
    rt.status = 'offline';

    if (code === 401 || code === 403) { // sesión cerrada desde el celular
      await wipe(rt, 'La sesión se cerró desde WhatsApp. Vuelve a vincular.');
      return;
    }
    if (!registered) { rt.status = 'idle'; rt.code = null; rt.error = 'El código venció o no se usó. Genera uno nuevo.'; closeSock(rt); return; }
    if (code === 440) { rt.status = 'idle'; rt.error = 'Se abrió esta sesión en otro lugar.'; closeSock(rt); return; }

    const delay = code === 515 ? 400 : Math.min(30000, 2000 * 2 ** Math.min(rt.retries++, 4));
    clearTimeout(rt.timer);
    rt.timer = setTimeout(() => connect(rt, null).catch((e) => { rt.error = e.message; }), delay);
  }
}

async function resolveChannel(sock) {
  if (cfg.channelJid || db.meta.data.channelJid) return;
  const md = await sock.newsletterMetadata('invite', cfg.channelInvite);
  if (md?.id) { db.meta.data.channelJid = md.id; db.meta.save(); console.log('[canal] id resuelto:', md.id); }
}

function closeSock(rt) {
  const s = rt.sock;
  rt.sock = null;
  try { s?.ev?.removeAllListeners?.(); } catch { /* */ }
  try { s?.end?.(undefined); } catch { /* */ }
}

async function wipe(rt, reason) {
  clearTimeout(rt.timer); clearTimeout(rt.pairTimer);
  closeSock(rt);
  fs.rmSync(sessDir(rt.id), { recursive: true, force: true });
  rt.status = 'idle'; rt.code = null; rt.error = reason || null;
  rt.rec.linked = false; rt.rec.number = '';
  db.bots.save();
}

// ───────── API pública ─────────
function mkRuntime(rec) {
  let rt = runtime.get(rec.id);
  if (!rt) {
    rt = { id: rec.id, rec, sock: null, status: 'idle', retries: 0, seen: new Set(), sent: new Set(), store: new Map(), owners: new Set([cfg.ownerNumber, rec.number].filter(Boolean)) };
    runtime.set(rec.id, rt);
  }
  rt.rec = rec;
  return rt;
}

export async function startBot(id) {
  const rec = db.bots.data.list[id];
  if (!rec) throw new Error('Ese bot no existe.');
  const rt = mkRuntime(rec);
  if (rt.sock && ['connecting', 'online', 'pairing'].includes(rt.status)) return rt;
  if (!hasCreds(id)) { rt.status = 'idle'; return rt; }
  rt.stopping = false; rt.error = null;
  await connect(rt, null);
  return rt;
}

export async function stopBot(id, reason) {
  const rt = runtime.get(id);
  if (!rt) return;
  rt.stopping = true;
  clearTimeout(rt.timer); clearTimeout(rt.pairTimer);
  closeSock(rt);
  rt.status = 'idle'; rt.code = null; rt.error = reason || null;
}

export async function restartBot(id) {
  await stopBot(id);
  const rt = runtime.get(id);
  if (rt) rt.stopping = false;
  return startBot(id);
}

// Solicita el código de vinculación (SHAR-KNEX) para un número
export async function pairBot(id, number) {
  const rec = db.bots.data.list[id];
  if (!rec) throw new Error('Ese bot no existe.');
  const n = validateNumber(number);
  const dup = Object.values(db.bots.data.list).find((b) => b.id !== id && b.linked && b.number === n);
  if (dup) throw new Error('Ese número ya está vinculado a otro bot.');

  const rt = mkRuntime(rec);
  await stopBot(id);
  fs.rmSync(sessDir(id), { recursive: true, force: true });
  rec.linked = false; rec.number = '';
  rt.stopping = false; rt.error = null; rt.retries = 0;

  const codeP = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('WhatsApp tardó en responder. Inténtalo otra vez.')), 45000);
    connect(rt, { number: n, requested: false, resolve: (c) => { clearTimeout(t); resolve(c); }, reject: (e) => { clearTimeout(t); reject(e); } }).catch(reject);
  });
  try {
    const code = await codeP;
    rec.pendingNumber = n; db.bots.save();
    return { code, shown: fmtCode(code), expiresAt: Date.now() + 3 * 60 * 1000 };
  } catch (e) {
    await stopBot(id);
    throw new Error(`No se pudo generar el código: ${e.message}`);
  }
}

export async function deleteBot(id) {
  const rt = runtime.get(id);
  if (rt?.sock) { try { await rt.sock.logout(); } catch { /* */ } }
  await stopBot(id);
  runtime.delete(id);
  fs.rmSync(sessDir(id), { recursive: true, force: true });
  delete db.bots.data.list[id];
  db.bots.save();
}

export function view(rec) {
  const rt = runtime.get(rec.id);
  return {
    id: rec.id, type: rec.type, name: rec.name, number: rec.number || '', prefixes: rec.prefixes, mode: rec.mode,
    banner: rec.banner ? `/uploads/${rec.banner}` : null, linked: !!rec.linked, owner: rec.owner, createdAt: rec.createdAt,
    status: rt?.status || 'idle', error: rt?.error || null,
    code: rt?.status === 'pairing' ? fmtCode(rt.code) : null,
    codeExpiresAt: rt?.status === 'pairing' ? rt.codeAt + 3 * 60 * 1000 : null,
    uptime: rt?.status === 'online' ? Date.now() - rt.startedAt : 0,
  };
}

// Arranca todos los bots ya vinculados, escalonados para no saturar
export async function restoreAll() {
  const bots = Object.values(db.bots.data.list).filter((b) => hasCreds(b.id));
  for (const rec of bots) {
    try { await startBot(rec.id); } catch (e) { console.error(`[${rec.id}] no arrancó:`, e.message); }
    await sleep(1500);
  }
  return bots.length;
}
