import { db } from '../lib/db.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';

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

export default [
  switchFor('onlyadmin', 'Solo admins', 'onlyAdmin', 'Solo los admins pueden usar los comandos del bot en el grupo'),
  switchFor('economia', 'Economía', 'economy', 'Activa o desactiva los comandos de economía en el grupo', true),
  switchFor('gacha', 'Gacha', 'gacha', 'Activa o desactiva los comandos de gacha en el grupo', true),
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
