import { db } from '../lib/db.js';
import { runtime } from '../lib/registry.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { dur } from '../lib/fmt.js';

const online = () => Object.values(db.bots.data.list).filter((b) => b.linked && runtime.get(b.id)?.status === 'online');
const hide = (n) => (n ? `+${String(n).slice(0, 4)}•••${String(n).slice(-4)}` : '—');

export default [
  {
    name: 'bots', aliases: ['botslista', 'conectados'], cat: 'socket', usage: '', desc: 'Lista de bots conectados',
    run: async (ctx) => {
      const list = online();
      const prim = ctx.isGroup ? db.chats.data.groups[ctx.chat]?.primary : null;
      if (!list.length) throw new CmdError('No hay bots conectados ahora mismo.', 'BOTS');
      const lines = list.map((b, i) => {
        const up = runtime.get(b.id)?.startedAt ? dur(Date.now() - runtime.get(b.id).startedAt) : '—';
        return `> ✎ *${i + 1}.* ${b.name}${b.id === prim ? ' ★' : ''}: ${hide(b.number)} · ${up}`;
      });
      await ctx.send({ text: `❀ *Bots conectados (${list.length})*\n${lines.join('\n')}${prim ? '\n\n> ✎ ★ = bot primario de este grupo' : ''}` }, { quoted: ctx.m });
    },
  },
  {
    name: 'setprimary', aliases: ['primario', 'botprimario'], cat: 'socket', usage: '<número o nombre del bot>', desc: 'Elige el bot primario del grupo', group: true, admin: true,
    run: async (ctx) => {
      const q = (ctx.text || '').trim().toLowerCase();
      if (!q) throw usageErr('Escribe el número o nombre del bot. Mira la lista con .bots');
      const list = online();
      const bot = list.find((b) => (b.number && b.number.includes(q.replace(/\D/g, '')) && q.replace(/\D/g, '').length >= 4) || b.name.toLowerCase() === q);
      if (!bot) throw new CmdError('No encontré ese bot conectado. Mira la lista con .bots', 'BOTS');
      ((db.chats.data.groups[ctx.chat] ||= {}).primary = bot.id); db.chats.save();
      await ctx.send({ text: `❀ *Bot primario*\n> ✎ *${bot.name}* ahora es el bot primario de este grupo.\n> ✎ Todos los comandos aquí los ejecutará él.` }, { quoted: ctx.m });
    },
  },
  {
    name: 'quitarprimary', aliases: ['noprimary'], cat: 'socket', usage: '', desc: 'Quita el bot primario del grupo', group: true, admin: true,
    run: async (ctx) => {
      delete (db.chats.data.groups[ctx.chat] || {}).primary; db.chats.save();
      await ctx.send({ text: '❀ *Bot primario*\n> ✎ Ahora todos los bots conectados responden en este grupo.' }, { quoted: ctx.m });
    },
  },
];
