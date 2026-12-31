// Saca a una persona del grupo (solo admins; el bot debe ser admin)
import { num } from '../lib/msg.js';

export default [
  {
    name: 'kick', aliases: ['sacar', 'expulsar'], cat: 'grupos', usage: '@usuario (o responde a su mensaje)', desc: 'Saca a una persona del grupo', group: true, admin: true,
    run: async (ctx) => {
      const t = ctx.target?.() || ctx.quoted?.sender || null;
      if (!t) throw new Error('Etiqueta a quien quieres sacar o responde a su mensaje.');
      if (num(t) === num(ctx.sock.user?.id || '')) throw new Error('No me puedo sacar a mí mismo.');
      await ctx.sock.groupParticipantsUpdate(ctx.chat, [t], 'remove');
      await ctx.send({ text: `✦ Sacado del grupo: *${num(t)}*` }, { quoted: ctx.m });
    },
  },
];
