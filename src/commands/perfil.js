import { db } from '../lib/db.js';
import { user } from '../lib/eco.js';
import { cfg } from '../config.js';
import { num } from '../lib/msg.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { runtime, stats } from '../lib/registry.js';
import { picOf } from '../lib/fast.js';
import { levelOf, xpOf, xpForLevel, streakOf, startStreak } from '../lib/progress.js';
import { clip, coins } from '../lib/fmt.js';

// Número real de una persona (si WhatsApp la muestra con ID interno, se busca su número)
export async function pnFor(sock, jid) {
  if (!jid) return null;
  const n = num(jid);
  if (String(jid).endsWith('@lid')) {
    try { const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(n); if (pn) return num(pn); } catch { /* sin mapa */ }
  }
  return n;
}
// Nombre visible: su nombre de perfil, o su nombre de WhatsApp, o su número (nunca un ID)
// Un número real tiene 8 a 13 dígitos; los IDs internos de WhatsApp son más largos y nunca se muestran
export const isPhone = (id) => /^\d{8,13}$/.test(String(id || ''));
// Nombre de WhatsApp de la persona: perfil, datos del bot o el nombre con el que escribe en cualquier grupo
export const nameOf = (id) => {
  const n = db.profiles.data.list[id]?.name || db.eco.data.users[id]?.name;
  if (n) return n;
  for (const g of Object.values(db.chats.data.groups)) { const m = g.members?.[id]; if (m) return m; }
  return 'usuario';
};
// Etiqueta: @nombre (WhatsApp la convierte en mención si se incluye su número en mentions)
// Etiqueta real: el texto lleva @ + identificador y la mención lleva el JID; WhatsApp la muestra con el nombre
export const tagOf = (id) => `@${id}`;
// Menciones: el número real de la persona (nunca un ID interno)
const mentionsFor = (ids) => ids.filter(Boolean).map((x) => `${x}@${isPhone(x) ? 's.whatsapp.net' : 'lid'}`);
export const mentionOf = (id) => mentionsFor([id]);

// Busca el perfil de la persona mencionada: prueba sus dos números posibles y usa el que tiene datos
async function findId(ctx, t) {
  if (!t) return ctx.uid;
  const cands = [...new Set([num(t), db.meta.data.alias?.[num(t)], await pnFor(ctx.sock, t)].filter(Boolean))];
  const has = (id) => !!(db.profiles.data.list[id] || db.eco.data.users[id] || db.stats.data.user[id] || db.gacha.data.users[id]);
  return cands.find(has) || cands[cands.length - 1];
}

export const prof = (uid) => (db.profiles.data.list[uid] ||= { name: '', age: '', desc: '', hobby: '' });
const save = () => db.profiles.save();
const setter = (key, label, max, title) => ({
  name: `set${key}`, aliases: [], cat: 'perfil', usage: `<${label}>`, desc: `Pon tu ${label}`,
  run: async (ctx) => {
    if (!ctx.text) throw usageErr(`Escribe tu ${label}.`);
    prof(ctx.uid)[key] = clip(ctx.text, max); save();
    await ctx.card({ title, body: `Listo, tu ${label} quedó guardado.`, rows: [[label[0].toUpperCase() + label.slice(1), clip(ctx.text, max)]] });
  },
});

const FIELDS = {
  pronombres: 'Pronombres', cumple: 'Cumpleaños', ciudad: 'Ciudad', color: 'Color favorito', anime: 'Anime favorito',
  cancion: 'Canción favorita', juego: 'Juego favorito', comida: 'Comida favorita', mascota: 'Mascota',
  instagram: 'Instagram', frase: 'Frase', estado: 'Estado',
};
// Solicitudes pendientes de matrimonio/divorcio (dura 2 minutos)
const PENDING = new Map();
const candidatesOf = async (sock, jid) => [...new Set([num(jid), await pnFor(sock, jid)].filter(Boolean))];
// Busca la solicitud de quien escribe (por su ID o por el que WhatsApp le da en el chat)
const pendingFor = async (ctx) => {
  // también la cuenta conectada al bot (cuando el mensaje sale desde ella) y el chat privado
  const own = ctx.sock?.user?.id ? num(ctx.sock.user.id) : null;
  const ids = [ctx.uid, num(ctx.sender), await pnFor(ctx.sock, ctx.sender), own, num(ctx.chat)];
  for (const id of ids.filter(Boolean)) {
    const r = PENDING.get(id); if (r) return { id, r };
  }
  return null;
};
const limitOf = (k) => (['frase', 'estado'].includes(k) ? 160 : 80);

export const perfilFields = FIELDS;



export default [
  {
    name: 'racha', aliases: ['streak'], cat: 'perfil', usage: '', desc: 'Activa tu racha de días (o reactívala si se enfrió)',
    run: async (ctx) => {
      const cur = streakOf(ctx.uid);
      if (cur && !cur.cold) {
        return ctx.send({ text: `🔥 Tu racha está activa: *${cur.days} día${cur.days === 1 ? '' : 's'}*.\n> ✎ Úsala cada día para no enfriarla.` }, { quoted: ctx.m });
      }
      const st = startStreak(ctx.uid);
      await ctx.send({ text: `🔥 Racha activada. Vas por *${st.days} día*.\n> ✎ Usa el bot cada día para mantenerla. Si faltas un día, se enfría.` }, { quoted: ctx.m });
    },
  },
  {
    name: 'perfil', aliases: ['profile', 'yo'], cat: 'perfil', usage: '[@usuario]', desc: 'Tu perfil completo con estadísticas',
    run: async (ctx) => {
      const t = ctx.target() || ctx.sender; const self = t === ctx.sender;
      const id = self ? ctx.uid : await findId(ctx, t);
      const p = prof(id); const u = user(id);
      // si la persona nunca usó el bot, se toma su nombre de los mensajes del grupo
      if (!self && !p.name && !db.eco.data.users[id]?.name && ctx.isGroup) {
        const memb = db.chats.data.groups[ctx.chat]?.members || {};
        if (memb[id]) p.name = memb[id];
      }
      const g = db.gacha.data.users[id];
      const cmds = db.stats.data.user[id] || 0;
      const rango = cmds >= 500 ? 'Leyenda' : cmds >= 150 ? 'Veterano' : cmds >= 40 ? 'Activo' : 'Nuevo';
      const pareja = p.married?.with;
      const esOwner = id === cfg.ownerNumber;
      const pic = await picOf(ctx.sock, t);
      const mentions = mentionsFor([id, pareja]);
      // pareja: si está en el grupo se etiqueta; si no, se muestra su nombre
      let parejaTxt = '';
      if (pareja) {
        const meta = ctx.isGroup ? await ctx.group().catch(() => null) : null;
        const enGrupo = meta?.participants?.some((x) => [x.id, x.lid, x.phoneNumber].filter(Boolean).some((y) => num(y) === pareja));
        parejaTxt = `${enGrupo && isPhone(pareja) ? `@${pareja}` : nameOf(pareja)} desde ${new Date(p.married.since).toLocaleDateString('es')}`;
      }
      // solo datos, sin títulos de sección
      const sec = (_titulo, filas) => {
        const lineas = filas.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `> ✎ ${k}: *${v}*`);
        return lineas.join('\n');
      };
      const lvl = levelOf(xpOf(id)); const xp = xpOf(id);
      const next = lvl >= 10000 ? 'máximo' : `${Math.max(0, xpForLevel(lvl + 1) - xp)} XP`;
      const rs = streakOf(id);
      const racha = !rs ? 'sin activar (.racha)' : rs.cold ? `❄️ fría (${rs.days} días) · escribe .racha` : `🔥 ${rs.days} día${rs.days === 1 ? '' : 's'}`;
      const dato = (k) => p[k] || '';
      const nombre = p.name || (self && ctx.pushName) || 'Sin nombre';

      const bloques = [];
      bloques.push(`✦ *${nombre}*${esOwner ? '' : `  ·  ${rango}`}`);
      bloques.push(sec('DATOS', [
        ['Usuario', tagOf(id)], ['Edad', dato('age')], ['Pronombres', dato('pronombres')], ['Cumpleaños', dato('cumple')],
        ['Ciudad', dato('ciudad')], ['Pasatiempo', dato('hobby')],
        ['Casadx con', pareja ? parejaTxt : (esOwner ? '' : 'nadie 💔')],
      ]));
      bloques.push(sec('GUSTOS', [
        ['Color', dato('color')], ['Anime', dato('anime')], ['Canción', dato('cancion')], ['Juego', dato('juego')],
        ['Comida', dato('comida')], ['Mascota', dato('mascota')], ['Instagram', dato('instagram')], ['Frase', dato('frase')], ['Estado', dato('estado')],
      ]));
      if (esOwner) {
        const st = stats();
        const subs = Object.values(db.bots.data.list).filter((b) => b.type === 'sub').length;
        const usuarios = Object.keys(db.users.data.list).length;
        const totalCmds = Object.values(db.stats.data.cmd).reduce((a, b) => a + b, 0);
        bloques.push(sec('BOT', [['Bots en línea', `${st.online} de ${st.total}`], ['Sub bots', subs], ['Usuarios', usuarios], ['Comandos ejecutados', totalCmds]]));
      }
      bloques.push(sec('ACTIVIDAD', [['Nivel', `${lvl} / 10000`], ['Para subir', next], ['Rango', rango], ['Comandos usados', cmds], ['Racha', racha]]));
      bloques.push(sec('ECONOMÍA', [['Monedas', coins(u.cash + u.bank)], ['En cartera', coins(u.cash)], ['En banco', coins(u.bank)]]));
      bloques.push(sec('GACHA', [['Waifus', (g?.chars || []).length], ['Valor', coins((g?.chars || []).reduce((x, c) => x + c.value, 0))]]));
      bloques.push(sec('', [['Ver perfil', 'toca .perfil']].slice(0, 0)));
      if (p.desc) bloques.push(clip(p.desc, 400));
      if (esOwner) bloques.push('POWERED BY SHARKY');

      const caption = bloques.filter(Boolean).join('\n\n');
      const opts = { forward: true, quoted: ctx.m };
      if (pic) return ctx.send({ image: { url: pic }, caption: clip(caption, 1000), mentions }, opts);
      return ctx.send({ text: caption, mentions }, opts);
    },
  },
  {
    name: 'setperfil', aliases: ['editarperfil', 'miperfil'], cat: 'perfil', usage: '<campo> <valor>', desc: 'Pon un dato en tu perfil (mira .perfilcampos)',
    run: async (ctx) => {
      const [k0, ...rest] = ctx.args; const key = (k0 || '').toLowerCase(); const val = rest.join(' ').trim();
      if (!FIELDS[key]) throw usageErr('Campo no válido. Mira la lista con .perfilcampos');
      if (!val) throw usageErr(`Escribe el valor. Ej: .setperfil ${key} ...`);
      prof(ctx.uid)[key] = clip(val, limitOf(key)); save();
      await ctx.card({ title: 'Perfil', body: `${FIELDS[key]} guardado.`, rows: [[FIELDS[key], clip(val, limitOf(key))]], forward: true });
    },
  },
  {
    name: 'perfilcampos', aliases: ['campos'], cat: 'perfil', usage: '', desc: 'Lista de datos que puedes poner en tu perfil',
    run: async (ctx) => {
      const lista = Object.entries(FIELDS).map(([k, label]) => `> ✎ *${k}*: ${label}`).join('\n');
      await ctx.send({ text: `✦ CAMPOS DEL PERFIL\n\n${lista}\n\n> ✎ Ejemplo: *.setperfil color azul*` }, { quoted: ctx.m });
    },
  },
  {
    name: 'marry', aliases: ['casarse', 'boda'], cat: 'perfil', usage: '@usuario', desc: 'Propón matrimonio (la otra persona escribe .aceptar en 2 min)', group: false,
    run: async (ctx) => {
      const t = ctx.target();
      if (!t) throw usageErr('Menciona a quien quieres casarte.');
      const tid = await pnFor(ctx.sock, t);
      if (tid === ctx.uid) throw new CmdError('No te puedes casar contigo mismo.', 'MARRY');
      if (prof(ctx.uid).married) throw new CmdError('Ya estás casadx. Usa .divorcio primero.', 'MARRY');
      if (prof(tid).married) throw new CmdError('Esa persona ya está casada.', 'MARRY');
      for (const id of await candidatesOf(ctx.sock, t)) PENDING.set(id, { type: 'marry', from: ctx.uid, exp: Date.now() + 120e3 });
      await ctx.send({ text: `💍 ✦ *PROPUESTA DE MATRIMONIO* ✦ 💍\n\n❀ ${tagOf(tid)} recibió una propuesta de ${tagOf(ctx.uid)}.\n> ✎ Para aceptar escribe *.aceptar*\n> ✎ Para rechazar escribe *.rechazar*\n> ✎ Tiempo: *2 minutos*` , mentions: mentionsFor([tid]) }, { quoted: ctx.m });
    },
  },
  {
    name: 'divorcio', aliases: ['divorce'], cat: 'perfil', usage: '', desc: 'Pide el divorcio (la pareja escribe .aceptar en 2 min)', group: false,
    run: async (ctx) => {
      const me = prof(ctx.uid);
      if (!me.married) throw new CmdError('No estás casadx con nadie.', 'DIVORCIO');
      const ex = me.married.with;
      for (const id of [ex]) PENDING.set(id, { type: 'divorce', from: ctx.uid, exp: Date.now() + 120e3 });
      await ctx.send({ text: `💔 ✦ *SOLICITUD DE DIVORCIO* ✦ 💔\n\n❀ ${tagOf(ex)}, ${tagOf(ctx.uid)} quiere divorciarse.\n> ✎ Para confirmar escribe *.aceptar*\n> ✎ Para cancelar escribe *.rechazar*\n> ✎ Tiempo: *2 minutos*` , mentions: mentionsFor([ex]) }, { quoted: ctx.m });
    },
  },
  {
    name: 'rechazar', aliases: ['rechazo', 'no'], cat: 'perfil', usage: '', desc: 'Rechaza una propuesta de matrimonio o de divorcio', group: false,
    run: async (ctx) => {
      const found = await pendingFor(ctx);
      if (!found || found.r.exp < Date.now()) throw new CmdError('No tienes solicitudes pendientes.', 'RECHAZAR');
      const req = found.r;
      for (const [k, v] of PENDING) if (v === req) PENDING.delete(k);
      const other = req.from;
      const txt = req.type === 'marry'
        ? `💔 ✦ *PROPUESTA RECHAZADA* ✦ 💔

❀ ${tagOf(ctx.uid)} rechazó la propuesta de ${tagOf(other)}.`
        : `✦ *DIVORCIO CANCELADO* ✦

❀ ${tagOf(ctx.uid)} no aceptó el divorcio de ${tagOf(other)}.`;
      await ctx.send({ text: txt, mentions: mentionsFor([other]) }, { quoted: ctx.m });
    },
  },
  {
    name: 'aceptar', aliases: ['acepto', 'si'], cat: 'perfil', usage: '', desc: 'Acepta una propuesta de matrimonio o de divorcio', group: false,
    run: async (ctx) => {
      const found = await pendingFor(ctx);
      if (!found || found.r.exp < Date.now()) { if (found) PENDING.delete(found.id); throw new CmdError('No tienes solicitudes pendientes o ya venció (2 min).', 'ACEPTAR'); }
      const req = found.r;
      for (const [k, v] of PENDING) if (v === req) PENDING.delete(k);
      const a = req.from; const b = ctx.uid;
      if (req.type === 'marry') {
        if (prof(a).married || prof(b).married) throw new CmdError('Una de las dos personas ya está casada.', 'MARRY');
        const now = Date.now();
        prof(a).married = { with: b, since: now }; prof(b).married = { with: a, since: now }; save();
        await ctx.send({ text: `💍 ✦ *¡CASADXS!* ✦ 💍\n\n❀ ${tagOf(a)} y ${tagOf(b)} ya están casadxs. 🎉` , mentions: mentionsFor([a, b]) }, { quoted: ctx.m });
      } else {
        delete prof(a).married; delete prof(b).married; save();
        await ctx.send({ text: `💔 ✦ *DIVORCIO* ✦ 💔\n\n❀ ${tagOf(a)} y ${tagOf(b)} ya no están casadxs.` , mentions: mentionsFor([a, b]) }, { quoted: ctx.m });
      }
    },
  },
  {
    name: 'setwelcome', aliases: ['bienvenida+'], cat: 'perfil', usage: '<texto con {user} {group}>', desc: 'Pon tu mensaje de bienvenida del grupo', group: true, admin: true,
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Escribe el texto. Usa {user} y {group}.');
      ((db.chats.data.groups[ctx.chat] ||= {}).welcomeText = ctx.text.slice(0, 500)); db.chats.save();
      await ctx.card({ title: 'Bienvenida', body: 'Mensaje de bienvenida guardado.' });
    },
  },
  {
    name: 'setbye', aliases: ['despedida'], cat: 'perfil', usage: '<texto con {user} {group}>', desc: 'Pon tu mensaje de despedida del grupo', group: true, admin: true,
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Escribe el texto. Usa {user} y {group}.');
      ((db.chats.data.groups[ctx.chat] ||= {}).byeText = ctx.text.slice(0, 500)); db.chats.save();
      await ctx.card({ title: 'Despedida', body: 'Mensaje de despedida guardado.' });
    },
  },
];
