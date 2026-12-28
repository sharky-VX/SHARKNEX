import { db } from '../lib/db.js';
import { clearSubMemory } from '../lib/memory.js';
import { num } from '../lib/msg.js';

const pick = (v) => (['ellen', 'shark', 'off'].includes(v) ? v : null);

export default [
  {
    name: 'menusy', aliases: ['menuowner', 'menusy'], cat: 'ia', usage: '', desc: 'Menú privado del creador (solo tú)', owner: true,
    run: async (ctx) => {
      const { registry } = await import('./index.js');
      const list = registry.commands.filter((c) => c.owner);
      const byCat = {};
      for (const c of list) (byCat[c.cat] ||= []).push(c);
      const text = `✦ *MENÚ DEL CREADOR* ✦\n\n${Object.entries(byCat).map(([cat, cmds]) => `❀ *${cat.toUpperCase()}*\n${cmds.map((c) => `> ✎ *.${c.name}*${c.usage ? ` ${c.usage}` : ''}\n> ${c.desc || ''}`).join('\n')}`).join('\n\n')}`;
      await ctx.send({ text }, { quoted: ctx.m });
    },
  },
  {
    name: 'borrarmemoria', cat: 'ia', usage: '[@usuario]', desc: 'Borra la memoria de Ellen y SHARK en los sub bots (no en el principal). Con @usuario, solo la de esa persona', owner: true,
    run: async (ctx) => {
      const t = ctx.target();
      const n = clearSubMemory(t ? num(t) : null);
      await ctx.send({ text: `✦ Memoria borrada en los sub bots${t ? ` para @${num(t)}` : ''}.\n> ✎ Conversaciones borradas: *${n}*\n> ✎ El bot principal no se toca.` }, { quoted: ctx.m });
    },
  },
  {
    name: 'privado', cat: 'ia', usage: 'ellen | shark | off', desc: 'Elige quién te responde en privado sin escribir el comando (solo bot principal)', owner: true,
    run: async (ctx) => {
      const v = pick((ctx.args[0] || '').toLowerCase());
      if (!v) throw new Error('Usa: .privado ellen | shark | off');
      db.meta.data.privAI = v; db.meta.save();
      await ctx.send({ text: v === 'off' ? '✦ Chat privado sin IA automática.' : `✦ En privado te responde *${v === 'shark' ? 'SHARK' : 'Ellen'}* sin escribir el comando.` }, { quoted: ctx.m });
    },
  },
  {
    name: 'diario', cat: 'ia', usage: 'ellen | shark | off', desc: 'Mensaje diario de Ellen o SHARK a tu número (solo bot principal)', owner: true,
    run: async (ctx) => {
      const v = pick((ctx.args[0] || '').toLowerCase());
      if (!v) throw new Error('Usa: .diario ellen | shark | off');
      db.meta.data.daily = { ai: v, last: '' }; db.meta.save();
      await ctx.send({ text: v === 'off' ? '✦ Mensaje diario apagado.' : `✦ Te escribirá *${v === 'shark' ? 'SHARK' : 'Ellen'}* todos los días a las 9:00 a. m.` }, { quoted: ctx.m });
    },
  },
];
