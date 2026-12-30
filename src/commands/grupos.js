import { db } from '../lib/db.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';
import { findParticipant, isAdminP } from '../lib/groups.js';

const gset = (chat) => (db.chats.data.groups[chat] ||= {});
const toggle = (ctx, key, label) => {
  const v = (ctx.args[0] || '').toLowerCase();
  if (!['on', 'off'].includes(v)) throw usageErr(`Usa on u off. Ahora está ${gset(ctx.chat)[key] ? 'activado' : 'desactivado'}.`);
  gset(ctx.chat)[key] = v === 'on';
  db.chats.save();
  return ctx.card({ title: label, rows: [['Estado', v === 'on' ? 'activado' : 'desactivado']] });
};
const participants = async (ctx) => (await ctx.group()).participants.map((p) => p.id);

async function manage(ctx, action, title, doneText) {
  const t = ctx.target();
  if (!t) throw usageErr('Menciona o responde al usuario.');
  const me = ctx.sock.user || {};
  if ([num(me.id), num(me.lid)].includes(num(t))) throw new CmdError('A mí no me toques.');
  await ctx.sock.groupParticipantsUpdate(ctx.chat, [t], action);
  await ctx.card({ title, body: `@${num(t)} ${doneText}`, mentions: [t] });
}

const warnsOf = (chat) => (db.chats.data.groups[chat] ||= {}).warns ||= {};

// Interruptor de grupo: on/off y guarda el valor en el grupo
const switchFor = (name, label, key, desc, invert = false) => ({
  name, cat: 'grupos', usage: 'on | off', desc, group: true, admin: true,
  run: async (ctx) => {
    const v = (ctx.args[0] || '').toLowerCase();
    if (!['on', 'off'].includes(v)) throw usageErr(`Usa on u off.`);
    const on = v === 'on';
    // onlyAdmin: true = activado; economy/gacha: false = desactivado
    (db.chats.data.groups[ctx.chat] ||= {})[key] = invert ? !on : on;
    db.chats.save();
    await ctx.card({ title: label, rows: [['Estado', on ? '✓ Activado' : '✘ Desactivado']] });
  },
});

const mutedOf = (chat) => ((db.chats.data.groups[chat] ||= {}).muted ||= {});

export default [
  {
    name: 'tag', aliases: ['etiquetar', 'repetir'], cat: 'grupos', usage: '(responde a cualquier mensaje)', desc: 'Repite el mensaje citado (texto, foto, video, audio, nota de voz, sticker o archivo) mencionando a todos', group: true, admin: true,
    run: async (ctx) => {
      const mentions = await participants(ctx);
      const media = ctx.media(['image', 'video', 'audio', 'sticker', 'document']);
      const cap = ctx.quoted?.text || '';
      if (media) {
        const buf = await media.download();
        if (media.kind === 'image') return ctx.send({ image: buf, caption: cap, mentions });
        if (media.kind === 'video') return ctx.send({ video: buf, caption: cap, mentions, mimetype: 'video/mp4' });
        if (media.kind === 'audio') return ctx.send({ audio: buf, mimetype: media.mime || 'audio/mp4', ptt: !!media.ptt });
        if (media.kind === 'sticker') return ctx.send({ sticker: buf });
        if (media.kind === 'document') return ctx.send({ document: buf, mimetype: media.mime || 'application/octet-stream', fileName: 'archivo', caption: cap, mentions });
      }
      const t = ctx.quoted?.text || ctx.text;
      if (!t) throw usageErr('Responde a un mensaje para repetirlo.');
      await ctx.send({ text: t, mentions });
    },
  },
  {
    name: 'bot', aliases: ['botonoff'], cat: 'grupos', usage: 'on | off', desc: 'Activa o pausa el bot en este grupo', group: true,
    run: async (ctx) => {
      const isLinked = ctx.fromMe || num(ctx.sender) === String(ctx.rt.rec.number || '');
      if (!isLinked && !(await ctx.isAdmin())) throw new CmdError('Solo un admin o el número del bot puede hacer eso.', 'BOT');
      const v = (ctx.args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(v)) throw usageErr('Usa on u off.');
      (db.chats.data.groups[ctx.chat] ||= {}).botOff = v === 'off';
      db.chats.save();
      const name = ctx.rt.rec.name || 'Bot';
      await ctx.send({ text: v === 'off'
        ? `✦ ${name.toUpperCase()}\n> ✎ Estado: *Bot desactivado*\n> ✎ ${name.charAt(0) + name.slice(1).toLowerCase()} está en pausa`
        : `✦ ${name.toUpperCase()}\n> ✎ Estado: *Bot activado*\n> ✎ ${name.charAt(0) + name.slice(1).toLowerCase()} volvió al trabajo` }, { quoted: ctx.m });
    },
  },
  {
    name: 'mute', aliases: ['silenciar'], cat: 'grupos', usage: '@usuario [minutos]', desc: 'Silencia a un miembro (se borran sus mensajes)', group: true, admin: true, botAdmin: true,
    run: async (ctx) => {
      const t = ctx.target();
      if (!t) throw usageErr('Menciona o responde al usuario. Ej: .mute @usuario 30');
      const who = findParticipant(await ctx.group(), [t]);
      if (isAdminP(who)) throw new CmdError('No puedo silenciar a un admin.');
      const mins = Number(ctx.args.find((a) => /^\d+$/.test(a)));
      mutedOf(ctx.chat)[num(t)] = mins ? Date.now() + mins * 60e3 : 0;
      db.chats.save();
      await ctx.card({ title: 'Silenciado', rows: [['Usuario', `@${num(t)}`], ['Tiempo', mins ? `${mins} min` : 'hasta quitarlo']], mentions: [t] });
    },
  },
  {
    name: 'unmute', aliases: ['desilenciar'], cat: 'grupos', usage: '@usuario', desc: 'Quita el silencio a un miembro', group: true, admin: true,
    run: async (ctx) => {
      const t = ctx.target();
      if (!t) throw usageErr('Menciona o responde al usuario.');
      delete mutedOf(ctx.chat)[num(t)]; db.chats.save();
      await ctx.card({ title: 'Silencio', body: `@${num(t)} ya puede escribir.`, mentions: [t] });
    },
  },
  {
    name: 'mutelist', aliases: ['silenciados'], cat: 'grupos', usage: '', desc: 'Lista de miembros silenciados', group: true, admin: true,
    run: async (ctx) => {
      const now = Date.now();
      const list = Object.entries(mutedOf(ctx.chat)).filter(([, exp]) => !exp || exp > now);
      if (!list.length) throw new CmdError('No hay nadie silenciado en este grupo.', 'MUTE');
      const lines = list.map(([id, exp], i) => `> ✎ *${i + 1}.* @${id}: ${exp ? `${Math.ceil((exp - now) / 60e3)} min` : 'indefinido'}`).join('\n');
      await ctx.send({ text: `✦ SILENCIADOS (${list.length})\n\n${lines}`, mentions: list.map(([id]) => `${id}@s.whatsapp.net`) }, { quoted: ctx.m });
    },
  },
  switchFor('onlyadmin', 'Solo admins', 'onlyAdmin', 'Solo los admins pueden usar los comandos del bot en el grupo'),
  switchFor('economia', 'Economía', 'economy', 'Activa o desactiva los comandos de economía en el grupo', true),
  switchFor('gacha', 'Gacha', 'gacha', 'Activa o desactiva los comandos de gacha en el grupo', true),
  {
    name: 'nsfw',
    aliases: ['nsfwmode'],
    cat: 'grupos',
    usage: 'on | off',
    desc: 'Activa o desactiva los comandos NSFW en el grupo',
    group: true,
    admin: true,
    run: async (ctx) => {
      const g = (db.chats.data.groups[ctx.chat] ||= {});
      const v = (ctx.args[0] || '').toLowerCase();
      if (!v) {
        const on = g.nsfw !== false;
        await ctx.card({ title: 'NSFW', rows: [['Estado', on ? 'Activado' : 'Desactivado'], ['Uso', '.nsfw on  |  .nsfw off']] });
        return;
      }
      if (!['on', 'off'].includes(v)) throw usageErr('Usa: .nsfw on  o  .nsfw off');
      g.nsfw = v === 'on';
      db.chats.save();
      await ctx.card({ title: 'NSFW', rows: [['Estado', v === 'on' ? 'Activado' : 'Desactivado']] });
    },
  },
  {
    name: 'miembros', aliases: ['members', 'cuantos'], cat: 'grupos', usage: '', desc: 'Cuántas personas hay en el grupo', group: true,
    run: async (ctx) => {
      const g = await ctx.group();
      const admins = g.participants.filter((p) => p.admin).length;
      await ctx.card({ title: 'Miembros', rows: [['Total', g.participants.length], ['Admins', admins]] });
    },
  },
  {
    name: 'reglas', aliases: ['rules', 'descripcion'], cat: 'grupos', usage: '', desc: 'Muestra la descripción y reglas del grupo', group: true,
    run: async (ctx) => {
      const g = await ctx.group();
      await ctx.card({ title: 'Reglas', body: g.desc ? g.desc.slice(0, 900) : 'Este grupo no tiene descripción.' });
    },
  },
  {
    name: 'warn', aliases: ['advertir', 'aviso2'], cat: 'grupos', usage: '@usuario <razón>', desc: 'Advierte a un miembro; con 3 advertencias sale del grupo', group: true, admin: true, botAdmin: true,
    run: async (ctx) => {
      const t = ctx.target();
      if (!t) throw usageErr('Menciona o responde al usuario y escribe la razón.');
      const reason = ctx.args.filter((a) => !a.startsWith('@')).join(' ') || 'sin razón';
      const w = warnsOf(ctx.chat);
      const n = (w[num(t)]?.n || 0) + 1;
      w[num(t)] = { n, last: reason };
      db.chats.save();
      if (n >= 3) {
        await ctx.sock.groupParticipantsUpdate(ctx.chat, [t], 'remove');
        delete w[num(t)]; db.chats.save();
        return ctx.card({ title: 'Expulsado', body: `@${num(t)} llegó a 3 advertencias. Última razón: ${reason}`, mentions: [t] });
      }
      await ctx.card({ title: 'Advertencia', rows: [['Usuario', `@${num(t)}`], ['Advertencias', `${n} de 3`], ['Razón', reason]], mentions: [t] });
    },
  },
  {
    name: 'unwarn', aliases: ['quitarwarn'], cat: 'grupos', usage: '@usuario', desc: 'Quita las advertencias de un miembro', group: true, admin: true,
    run: async (ctx) => {
      const t = ctx.target();
      if (!t) throw usageErr('Menciona o responde al usuario.');
      delete warnsOf(ctx.chat)[num(t)]; db.chats.save();
      await ctx.card({ title: 'Advertencias', body: `@${num(t)} quedó sin advertencias.`, mentions: [t] });
    },
  },

  {
    name: 'todos', aliases: ['tagall', 'invocar'], cat: 'grupos', usage: '[mensaje]', desc: 'Menciona a todos los miembros', group: true, admin: true,
    run: async (ctx) => {
      const ids = await participants(ctx);
      const list = ids.map((j) => `│ ✦ @${num(j)}`).join('\n');
      await ctx.card({ title: 'Invocación', rows: [['Miembros', ids.length], ['Mensaje', ctx.text || 'Atención']], body: list, mentions: ids });
    },
  },
  {
    name: 'hidetag', aliases: ['aviso', 'notificar'], cat: 'grupos', usage: '<mensaje>', desc: 'Avisa a todos sin mostrar la lista', group: true, admin: true,
    run: async (ctx) => {
      const t = ctx.text || ctx.quoted?.text;
      if (!t) throw usageErr('Escribe el aviso.');
      await ctx.card({ title: 'Aviso', body: t, mentions: await participants(ctx), quote: false });
    },
  },
  { name: 'kick', aliases: ['sacar', 'expulsar'], cat: 'grupos', usage: '@usuario', desc: 'Expulsa a un miembro', group: true, admin: true, botAdmin: true, run: (c) => manage(c, 'remove', 'Expulsión', 'fue expulsado del grupo.') },
  { name: 'promote', aliases: ['daradmin'], cat: 'grupos', usage: '@usuario', desc: 'Da admin a un miembro', group: true, admin: true, botAdmin: true, run: (c) => manage(c, 'promote', 'Admin', 'ahora es admin.') },
  { name: 'demote', aliases: ['quitaradmin'], cat: 'grupos', usage: '@usuario', desc: 'Quita el admin a un miembro', group: true, admin: true, botAdmin: true, run: (c) => manage(c, 'demote', 'Admin', 'ya no es admin.') },
  {
    name: 'grupo', aliases: ['group'], cat: 'grupos', usage: 'abrir | cerrar', desc: 'Abre o cierra el chat del grupo', group: true, admin: true, botAdmin: true,
    run: async (ctx) => {
      const v = (ctx.args[0] || '').toLowerCase();
      if (!['abrir', 'cerrar', 'open', 'close'].includes(v)) throw usageErr('Usa abrir o cerrar.');
      const open = ['abrir', 'open'].includes(v);
      await ctx.sock.groupSettingUpdate(ctx.chat, open ? 'not_announcement' : 'announcement');
      await ctx.card({ title: 'Grupo', rows: [['Chat', open ? 'abierto para todos' : 'solo admins']] });
    },
  },
  {
    name: 'link', aliases: ['enlace', 'linkgrupo'], cat: 'grupos', usage: '', desc: 'Enlace de invitación del grupo', group: true, botAdmin: true,
    run: async (ctx) => {
      const code = await ctx.sock.groupInviteCode(ctx.chat);
      await ctx.card({ title: 'Enlace', rows: [['Grupo', (await ctx.group()).subject], ['Link', `https://chat.whatsapp.com/${code}`]] });
    },
  },
  { name: 'antilink', cat: 'grupos', usage: 'on | off', desc: 'Expulsa a quien envíe enlaces de grupos', group: true, admin: true, botAdmin: true, run: (c) => toggle(c, 'antilink', 'Antilink') },
  { name: 'ellenauto', aliases: ['autoellen'], cat: 'grupos', usage: 'on | off', desc: 'Ellen responde a todo el grupo sin escribir su nombre (texto, audio, stickers)', group: true, admin: true, run: (c) => toggle(c, 'ellenAuto', 'Ellen automática') },
  { name: 'bye', aliases: ['despedidas'], cat: 'grupos', usage: 'on | off', desc: 'Despide a quien sale del grupo', group: true, admin: true, run: (c) => toggle(c, 'bye', 'Despedida') },
  { name: 'welcome', aliases: ['bienvenida'], cat: 'grupos', usage: 'on | off', desc: 'Da la bienvenida a los nuevos', group: true, admin: true, run: (c) => toggle(c, 'welcome', 'Bienvenida') },
];
