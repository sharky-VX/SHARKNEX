import { db } from '../lib/db.js';
import { runtime } from '../lib/registry.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { PREFIX_CHOICES } from '../lib/msg.js';

export default [
  {
    name: 'subbots', aliases: ['sockets', 'listasubbots'], cat: 'socket', usage: '', desc: 'Cuántos sub bots hay y cuáles están en línea',
    run: async (ctx) => {
      const subs = Object.values(db.bots.data.list).filter((b) => b.type === 'sub');
      const on = subs.filter((b) => runtime.get(b.id)?.status === 'online');
      await ctx.card({
        title: 'Sockets', rows: [['Sub bots', subs.length], ['En línea', on.length]],
        body: on.slice(0, 15).map((b, i) => `│ ✦ *${i + 1}.* ${b.name} ── +${String(b.number).slice(0, -4)}••••`).join('\n') || undefined,
      });
    },
  },
  {
    name: 'setprefix', aliases: ['prefijo+'], cat: 'socket', usage: '/ . # ! none', desc: 'Cambia los prefijos de este bot', owner: true,
    run: async (ctx) => {
      const p = ctx.args.filter((a) => PREFIX_CHOICES.includes(a.toLowerCase()));
      if (!p.length) throw usageErr('Elige uno o varios: / . # ! none');
      ctx.rt.rec.prefixes = [...new Set(p.map((a) => a.toLowerCase()))]; db.bots.save();
      await ctx.card({ title: 'Prefijos', rows: [['Activos', ctx.rt.rec.prefixes.join(' ')]] });
    },
  },
  {
    name: 'setname', aliases: ['nombrebot'], cat: 'socket', usage: '<nombre>', desc: 'Cambia el nombre del bot en el menú', owner: true,
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Escribe el nombre.');
      ctx.rt.rec.name = ctx.text.slice(0, 24).toUpperCase(); db.bots.save();
      await ctx.card({ title: 'Nombre', rows: [['Ahora', ctx.rt.rec.name]] });
    },
  },
  {
    name: 'modo', aliases: ['mode'], cat: 'socket', usage: 'public | private', desc: 'Público (todos) o privado (solo tú)', owner: true,
    run: async (ctx) => {
      const m = (ctx.args[0] || '').toLowerCase();
      if (!['public', 'private'].includes(m)) throw usageErr('Usa public o private.');
      ctx.rt.rec.mode = m; db.bots.save();
      await ctx.card({ title: 'Modo', rows: [['Ahora', m]] });
    },
  },
];
