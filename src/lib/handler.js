import { cfg } from '../config.js';
import { db } from './db.js';
import { registry } from '../commands/index.js';
import { startDaily } from './daily.js';
startDaily();
import { runtime } from './registry.js';
import { picOf } from './fast.js';
import { touch } from './progress.js';
import { card as buildCard } from './fmt.js';
import { CmdError } from './errors.js';
import { send } from './send.js';
import { unwrap, ctype, textOf, num, isGroupJid, isPn, MEDIA, parseCommand } from './msg.js';
import { getMeta, findParticipant, isAdminP, once } from './groups.js';
import { captureViewOnce } from './viewonce.js';

const SKIP = new Set(['protocolMessage', 'reactionMessage', 'senderKeyDistributionMessage', 'pollUpdateMessage',
  'keepInChatMessage', 'encReactionMessage', 'editedMessage', 'pinInChatMessage', 'messageContextInfo']);

const remember = (set, id, cap) => { set.add(id); if (set.size > cap) set.delete(set.values().next().value); };
const tsOf = (t) => (t && typeof t === 'object' ? (t.low ?? Number(t.toString())) : Number(t));

// Reacciones en orden (nunca bloquean la ejecución del comando)
function reactor(sock, key) {
  let chain = Promise.resolve();
  return (emoji) => {
    chain = chain.then(() => sock.sendMessage(key.remoteJid, { react: { text: emoji, key } })).catch(() => {});
    return chain;
  };
}

export function handleUpsert(rt, ev) {
  for (const m of ev.messages || []) {
    onMessage(rt, m, ev.type).catch((e) => console.error(`[${rt.id}] handler:`, e?.message || e));
  }
}

const bizCache = new Map();
async function isBusiness(sock, jids) {
  for (const j of jids) {
    const k = num(j); const c = bizCache.get(k);
    if (c && Date.now() - c.t < 3600e3) { if (c.v) return true; continue; }
    let v = false;
    try { const p = await sock.getBusinessProfile(j); v = !!p?.wid; } catch { v = false; }
    bizCache.set(k, { t: Date.now(), v });
    if (bizCache.size > 5000) bizCache.delete(bizCache.keys().next().value);
    if (v) return true;
  }
  return false;
}

async function onMessage(rt, m, type) {
  const key = m.key;
  if (!key?.id || !m.message) return;
  const chat = key.remoteJid;
  if (!chat || chat === 'status@broadcast' || chat.endsWith('@newsletter') || chat.endsWith('@broadcast')) return;

  // CAPTURAR MEDIA ANTES de filtrar seen/sent (view-once caduca rapido)
  {
    const raw = m.message || {};
    const hasVO = !!(raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension
      || raw.ephemeralMessage?.message?.viewOnceMessage
      || raw.ephemeralMessage?.message?.viewOnceMessageV2
      || raw.ephemeralMessage?.message?.viewOnceMessageV2Extension);
    const inner = unwrap(raw);
    const mt = ctype(inner);
    if (hasVO || MEDIA[mt]) {
      try {
        rt.store.set(String(key.id), { key: m.key, message: m.message, messageTimestamp: m.messageTimestamp, pushName: m.pushName });
        if (rt.store.size > 800) rt.store.delete(rt.store.keys().next().value);
      } catch { /* */ }
      captureViewOnce(rt, m).catch(() => {});
    }
  }

  if (rt.sent.has(key.id) || rt.seen.has(key.id)) return;
  remember(rt.seen, key.id, 1000);

  // Guardar media y view-once para .ver / descargas posteriores
  {
    const raw = m.message || {};
    const hasVO = !!(raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension
      || raw.ephemeralMessage?.message?.viewOnceMessage
      || raw.ephemeralMessage?.message?.viewOnceMessageV2);
    const inner = unwrap(raw);
    const mt = ctype(inner);
    if (hasVO || MEDIA[mt]) {
      rt.store.set(key.id, m);
      if (rt.store.size > 800) rt.store.delete(rt.store.keys().next().value);
      // Descargar YA (las URLs de view-once caducan al abrir)
      captureViewOnce(rt, m).catch(() => {});
    }
  }

  // mensajes viejos (historial / reconexión) no se ejecutan
  const age = Date.now() / 1000 - tsOf(m.messageTimestamp);
  if (Number.isFinite(age) && age > (type === 'notify' ? 300 : 60)) return;

  const msg = unwrap(m.message);
  const t = ctype(msg);
  if (!t || SKIP.has(t)) return;

  const sock = rt.sock;
  const me = sock.user || {};
  const fromMe = !!key.fromMe;
  const isGroup = isGroupJid(chat);

  // identidades del remitente (PN y LID)
  const senderIds = [key.participant, key.participantAlt, key.participantPn, key.remoteJidAlt, isGroup ? null : chat].filter(Boolean);
  // Relaciona el ID interno de WhatsApp con el número real (así .perfil encuentra los datos)
  {
    const ids = senderIds.map(num);
    const phones = ids.filter((x) => /^\d{8,13}$/.test(x));
    const lids = ids.filter((x) => /^\d{14,}$/.test(x));
    if (phones.length && lids.length) {
      db.meta.data.alias ||= {};
      for (const l of lids) if (db.meta.data.alias[l] !== phones[0]) { db.meta.data.alias[l] = phones[0]; db.meta.save(); }
    }
  }
  if (fromMe) senderIds.push(me.id, me.lid);
  const sender = fromMe ? (me.id || chat) : (key.participant || chat);
  const text = textOf(msg);

  if (isGroup && text) antilink(rt, m, chat, text, senderIds).catch(() => {})
  if (isGroup && !fromMe && t === 'imageMessage' && db.chats.data.groups[chat]?.autoMod !== false) {
    import('./automod.js').then((mod) => mod.autoModImage(rt, m, chat, sender)).catch(() => {});
  };
  if (isGroup && !fromMe && m.pushName) {
    const gm = (db.chats.data.groups[chat] ||= {}); const mem = (gm.members ||= {});
    // historial reciente del grupo (lo ve Ellen y SHARK aunque estén apagadas)
    const rec = (gm.recent ||= []);
    rec.push({ n: (m.pushName || '').slice(0, 24), id: num(sender), t: (text || `[${t || 'mensaje'}]`).slice(0, 300), at: Date.now() });
    if (rec.length > 200) rec.splice(0, rec.length - 200);
    if (mem[num(sender)] !== m.pushName.slice(0, 24)) { mem[num(sender)] = m.pushName.slice(0, 24); db.chats.save(); }
  }
  if (isGroup && !fromMe) {
    const mt = db.chats.data.groups[chat]?.muted || {};
    const exp = mt[num(sender)] ?? mt[num(key.participant || '')];
    if (exp !== undefined && (exp === 0 || exp > Date.now())) {
      const who = findParticipant(await getMeta(sock, chat), senderIds);
      const ownerLike = senderIds.some((j) => rt.owners.has(num(j)));
      if (!isAdminP(who) && !ownerLike) { await sock.sendMessage(chat, { delete: key }).catch(() => {}); return; }
    }
  }

  const rec = rt.rec;
  let parsed = parseCommand(text, rec.prefixes?.length ? rec.prefixes : ['none']);
  let cmd = parsed && registry.byName.get(parsed.name);
  // Privado del creador con el bot principal: responde la IA elegida sin escribir el comando
  if (!cmd && !isGroup && text && (rt.id === 'main' || rt.type === 'main') && (fromMe || senderIds.some((j) => rt.owners.has(num(j))))) {
    const pAI = db.meta.data.privAI || 'shark';
    if (pAI !== 'off') {
      // grupos (listar, contar, agregarme) si lo piden; si no, responde la IA elegida
      const { groupCommand } = await import('./groupmgr.js');
      const gr = await groupCommand(sock, text).catch(() => null);
      if (gr) { await sock.sendMessage(chat, { text: gr }, { quoted: m }).catch(() => {}); return; }
      parsed = { used: '', name: pAI, argText: text.trim(), noPrefix: true, auto: true };
      cmd = registry.byName.get(pAI);
    }
  }
  // SHARK automático (sharkauto on): responde a los mensajes del grupo, sin escribir su nombre
  if (!cmd && isGroup && !fromMe && text && db.chats.data.groups[chat]?.sharkAuto === true) {
    const lastS = rt.sharkAt?.get(chat) || 0;
    if (Date.now() - lastS > 3000) {
      (rt.sharkAt ||= new Map()).set(chat, Date.now());
      parsed = { used: '', name: 'shark', argText: text.trim(), noPrefix: true, auto: true };
      cmd = registry.byName.get('shark');
    }
  }
  if (!cmd && isGroup && !fromMe && db.chats.data.groups[chat]?.ellenAuto === true && (text || t === 'audioMessage' || t === 'stickerMessage')) {
    const last = rt.autoAt?.get(chat) || 0;
    if (Date.now() - last > 2500) {
      (rt.autoAt ||= new Map()).set(chat, Date.now());
      parsed = { used: '', name: 'ellen', argText: (text || '').trim(), noPrefix: true, auto: true };
      cmd = registry.byName.get('ellen');
    }
  }
  if (!parsed || !cmd) return;
  // Bot primario del grupo: si está en línea, solo él ejecuta los comandos ahí
  if (isGroup) {
    const pid = db.chats.data.groups[chat]?.primary;
    if (pid && pid !== rt.rec.id && runtime.get(pid)?.status === 'online') return;
  }
  if (parsed.noPrefix && cmd.prefixOnly?.includes(parsed.name)) return;

  // Solo el bot principal tiene dueño del sistema. Un sub bot solo lo maneja quien lo creó
  // (decorar su bot y elegir su prefijo); nunca marca a nadie como owner del sistema.
  const isMainRt = rt.id === 'main' || rt.type === 'main';
  const subOwner = rt.rec?.owner ? num(rt.rec.owner) : null;
  let isOwner = isMainRt
    ? (fromMe || senderIds.some((j) => rt.owners.has(num(j))))
    : (!!subOwner && senderIds.some((j) => num(j) === subOwner));
  // dueño del sistema: solo el número oficial del creador, y solo en el bot principal
  const realOwner = isMainRt && senderIds.some((j) => num(j) === cfg.ownerNumber);

  // decorar el bot (nombre, prefijo, banner): solo el propio sub bot o el creador del sistema
  const DECOR = ['setname', 'setprefix', 'setbanner'];
  if (DECOR.includes(cmd.name)) {
    const sistema = senderIds.some((j) => num(j) === cfg.ownerNumber);
    if (!(fromMe || sistema)) return;
    isOwner = true;
  }
  // comandos de owner: si los ejecuta otra persona, el bot no responde ni reacciona
  if (cmd.owner && !realOwner) return;
  // el menú no lleva reacciones de emoji
  const react = ['menu', 'ping'].includes(cmd.name) ? () => {} : reactor(sock, key);
  react('🕒');

  const pnJid = senderIds.find(isPn) || sender;
  const uid = num(pnJid);
  const argText = parsed.argText;

  // citado
  const ci = msg[t]?.contextInfo;
  let quoted = null;
  if (ci?.quotedMessage) {
    const qm = unwrap(ci.quotedMessage);
    quoted = {
      msg: qm, id: ci.stanzaId, sender: ci.participant || (isGroup ? null : chat), text: textOf(qm),
      key: { remoteJid: chat, id: ci.stanzaId, participant: ci.participant },
    };
  }
  const mentioned = ci?.mentionedJid || [];

  const mediaOf = (kinds) => {
    for (const s of [{ msg, key }, quoted && { msg: quoted.msg, key: quoted.key }]) {
      if (!s) continue;
      const mt = ctype(s.msg);
      const kind = MEDIA[mt];
      if (kind && (!kinds || kinds.includes(kind))) {
        const c = s.msg[mt];
        return {
          kind, mime: c.mimetype, seconds: c.seconds, animated: !!(c.isAnimated || c.gifPlayback), ptt: !!c.ptt,
          download: async () => {
            const { WA } = await import('./wa.js');
            // Preferir el mensaje completo del store (necesario para view-once / reintentos)
            const stored = s.key?.id ? rt.store.get(s.key.id) : null;
            const payload = stored
              ? { key: stored.key || s.key, message: stored.message }
              : { key: s.key, message: { [mt]: c } };
            return WA.downloadMediaMessage(payload, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
          },
        };
      }
    }
    return null;
  };

  const ctx = {
    rt, bot: rt, sock, m, key, chat, isGroup, sender, senderIds, uid, fromMe, isOwner,
    pushName: m.pushName || '', name: parsed.name, prefix: parsed.used,
    text: argText, args: argText ? argText.split(/\s+/) : [], raw: text, quoted, mentioned, registry,
    react,
    media: mediaOf,
    send: (content, o = {}) => send(rt, chat, content, { quoted: m, ...o }),
    card: ({ title, rows, body, foot, image, video, mentions, quote = true, forward = false, x = false }) => {
      const out = buildCard({ title, rows, body, foot, x });
      const content = image ? { image, caption: out } : video ? { video, caption: out } : { text: out };
      if (mentions?.length) content.mentions = mentions;
      return send(rt, chat, content, { quoted: quote ? m : undefined, forward });
    },
    group: () => getMeta(sock, chat),
    async isAdmin() { const p = findParticipant(await getMeta(sock, chat), senderIds); return isAdminP(p); },
    async botIsAdmin() { const p = findParticipant(await getMeta(sock, chat), [me.id, me.lid]); return isAdminP(p); },
    target() { return mentioned[0] || quoted?.sender || null; },
  };

  if (isGroup) {
    const gc = db.chats.data.groups[chat] || {};
    const ownerLike = fromMe || senderIds.some((j) => rt.owners.has(num(j)));
    if (gc.onlyAdmin === true && !ownerLike && cmd.name !== 'onlyadmin') {
      const who = findParticipant(await getMeta(sock, chat), senderIds);
      if (!isAdminP(who)) return; // en modo solo admins, los demás no reciben respuesta
    }
    if (gc.botOff && cmd.name !== 'bot') {
      if (parsed.auto) return; // la respuesta automática de Ellen se queda callada
      const name = rt.rec.name || 'Bot';
      await send(rt, chat, { text: `✦ ${name.toUpperCase()}\n> ✎ Estado: *Bot desactivado*\n> ✎ ${name.charAt(0) + name.slice(1).toLowerCase()} está en pausa` }, { quoted: m }).catch(() => {});
      return;
    }
    const off = (cat) => (cat === 'economia' && gc.economy === false) || (cat === 'gacha' && gc.gacha === false) || (cat === 'nsfw' && gc.nsfw === false);
    if (off(cmd.cat)) {
      const label = cmd.cat === 'gacha' ? 'Gacha' : cmd.cat === 'nsfw' ? 'NSFW' : 'Economía';
      const cmdOn = cmd.cat === 'gacha' ? 'gacha' : cmd.cat === 'nsfw' ? 'nsfw' : 'economia';
      await send(rt, chat, { text: buildCard({ title: label, body: `Está desactivado en este grupo. Un admin puede activarlo con .${cmdOn} on` }) }, { quoted: m }).catch(() => {});
      return;
    }
  }
  const timer = setTimeout(() => react('⌛'), 700);
  try {
    if (rec.mode === 'private' && !isOwner && !['menu'].includes(cmd.name)) throw new CmdError('Este bot está en modo privado.', 'PRIVADO');
    if (cmd.group && !isGroup) throw new CmdError('Este comando solo funciona en grupos.');
    if (cmd.owner && !isOwner) throw new CmdError('Solo el owner puede usar este comando.');
    if (cmd.admin && !isOwner && !(await ctx.isAdmin())) throw new CmdError('Solo los admins del grupo pueden usar esto.');
    if (cmd.botAdmin && !(await ctx.botIsAdmin())) throw new CmdError('Necesito ser admin del grupo para hacer eso.');
    if (ctx.pushName) { const u = db.eco.data.users[uid]; if (u && u.name !== ctx.pushName) { u.name = ctx.pushName; db.eco.save(); } }
    await cmd.run(ctx);
    db.stats.data.cmd[cmd.name] = (db.stats.data.cmd[cmd.name] || 0) + 1;
    db.stats.data.user[uid] = (db.stats.data.user[uid] || 0) + 1; db.stats.save();
    touch(uid);
    clearTimeout(timer);
    react('✔️');
  } catch (e) {
    clearTimeout(timer);
    react('✖️');
    db.stats.data.err[cmd.name] = (db.stats.data.err[cmd.name] || 0) + 1; db.stats.save();
    if (!e?.user) console.error(`[${rt.id}] ${cmd.name}:`, e?.message || e);
    const body = e?.user ? e.message : `Algo falló: ${String(e?.message || e).slice(0, 160)}`;
    const ej = e?.showUsage && cmd.usage ? `\n> ✎ Ej: ${parsed.used || ''}${cmd.name} ${cmd.usage}` : '';
    send(rt, chat, { text: `✦ ${body}${ej}` }, { quoted: m }).catch(() => {});
  }
}

async function antilink(rt, m, chat, text, ids) {
  const g = db.chats.data.groups[chat];
  if (!g?.antilink || m.key.fromMe) return;
  if (!/chat\.whatsapp\.com\/[A-Za-z0-9]{10,}/i.test(text)) return;
  const sock = rt.sock;
  const meta = await getMeta(sock, chat);
  if (!isAdminP(findParticipant(meta, [sock.user?.id, sock.user?.lid]))) return;
  const who = findParticipant(meta, ids);
  if (!who || isAdminP(who)) return;
  if (!once(`antilink:${m.key.id}`)) return;
  await sock.sendMessage(chat, { delete: m.key }).catch(() => {});
  await sock.groupParticipantsUpdate(chat, [who.id], 'remove').catch(() => {});
  await sock.sendMessage(chat, {
    text: buildCard({ title: 'ANTILINK', body: `@${num(who.id)} fue expulsado por enviar un enlace de grupo.` }),
    mentions: [who.id],
  }).catch(() => {});
}

// Bienvenida / despedida: foto de perfil, texto largo y reenviado del canal
async function greet(rt, ev, jid, kind) {
  const sock = rt.sock;
  let meta = null;
  try { meta = await getMeta(sock, ev.id); } catch { /* */ }
  const name = meta?.subject || 'el grupo';
  const count = meta?.participants?.length || 0;
  const admins = meta?.participants?.filter((p) => p.admin).length || 0;
  const tag = `@${num(jid)}`;
  const pic = await picOf(sock, jid);
  const hora = new Date().toLocaleString('es', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' });
  const body = kind === 'add'
    ? `✦ ¡BIENVENIDO/A A ${name.toUpperCase()}!\n\n` +
      `> ✎ Hola ${tag}, qué gusto tenerte aquí.\n` +
      `> ✎ Ahora somos *${count}* miembros, con *${admins}* admins.\n` +
      `> ✎ Lee las reglas con *.reglas* y revisa los comandos con *.menu*.\n` +
      `> ✎ Si necesitas algo, escribe *ellen* y te respondo.\n` +
      `> ✎ Entraste el *${hora}*.\n\n` +
      `❀ Disfruta tu estadía y respeta a la comunidad.`
    : `✦ ADIÓS, ${name.toUpperCase()}\n\n` +
      `> ✎ ${tag} salió del grupo.\n` +
      `> ✎ Ahora quedamos *${count}* miembros.\n` +
      `> ✎ Salió el *${hora}*.\n\n` +
      `❀ Te deseamos lo mejor. Las puertas siempre están abiertas.`;
  const opts = { forward: true, quoted: undefined };
  if (pic) return send(rt, ev.id, { image: { url: pic }, caption: body, mentions: [jid] }, opts);
  return send(rt, ev.id, { text: body, mentions: [jid] }, opts);
}

export async function handleParticipants(rt, ev) {
  const g = db.chats.data.groups[ev.id] || {};
  const jids = (ev.participants || []).map((p) => (typeof p === 'string' ? p : p.id || p.phoneNumber)).filter(Boolean);
  if (!jids.length) return;
  if (ev.action === 'add' && g.welcome) {
    if (!once(`welcome:${ev.id}:${jids.join(',')}`, 20000)) return;
    await Promise.all(jids.map((j) => greet(rt, ev, j, 'add').catch(() => {})));
  }
  if (ev.action === 'remove' && g.bye) {
    await Promise.all(jids.map((j) => greet(rt, ev, j, 'remove').catch(() => {})));
  }
}
