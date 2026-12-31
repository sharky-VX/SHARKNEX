// Comandos de antibots (solo admins del grupo)
import { db } from '../lib/db.js';
import { num } from '../lib/msg.js';

export default [
  {
    name: 'antibots', cat: 'grupos', usage: 'on | off', desc: 'Activa o apaga la expulsión de bots externos en este grupo', group: true, admin: true,
    run: async (ctx) => {
      const v = (ctx.args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(v)) throw new Error('Usa: .antibots on | off');
      const g = (db.chats.data.groups[ctx.chat] ||= {});
      g.antibots = v === 'on';
      g.botBlock ||= {};
      db.chats.save();
      await ctx.send({ text: v === 'on' ? '✦ Antibots activado. Los bots que marques se expulsan al escribir.' : '✦ Antibots apagado.' }, { quoted: ctx.m });
    },
  },
  {
    name: 'antibot', cat: 'grupos', usage: 'add | del @bot', desc: 'Agrega o quita un bot externo de la lista de expulsión', group: true, admin: true,
    run: async (ctx) => {
      const sub = (ctx.args[0] || '').toLowerCase();
      const t = ctx.target?.() || ctx.quoted?.sender || null;
      if (!['add', 'del'].includes(sub) || !t) throw new Error('Usa: .antibot add @bot  o  .antibot del @bot');
      const g = (db.chats.data.groups[ctx.chat] ||= {});
      g.botBlock ||= {};
      if (sub === 'add') g.botBlock[num(t)] = true; else delete g.botBlock[num(t)];
      db.chats.save();
      await ctx.send({ text: `✦ Bot ${sub === 'add' ? 'agregado a' : 'quitado de'} la lista de expulsión.` }, { quoted: ctx.m });
    },
  },
];
