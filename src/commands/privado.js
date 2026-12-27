import { db } from '../lib/db.js';

const pick = (v) => (['ellen', 'shark', 'off'].includes(v) ? v : null);

export default [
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
