// Banea o desbanea el chat donde se escribe. Solo lo usa el número vinculado al bot.
import { db } from '../lib/db.js';

export default [
  {
    name: 'banchat', cat: 'socket', usage: '', desc: 'Banea este chat (el bot deja de responder). Escríbelo otra vez para desbanear', selfOnly: true,
    run: async (ctx) => {
      const b = (db.meta.data.bannedChats ||= {});
      if (b[ctx.chat]) {
        delete b[ctx.chat]; db.meta.save();
        await ctx.send({ text: '✦ Chat desbaneado. Ya respondo aquí.' }, { quoted: ctx.m });
      } else {
        b[ctx.chat] = true; db.meta.save();
        await ctx.send({ text: '✦ Chat baneado. Escribe .banchat otra vez para desbanearlo.' }, { quoted: ctx.m });
      }
    },
  },
];
