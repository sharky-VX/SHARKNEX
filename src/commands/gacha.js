import { db } from '../lib/db.js';
import { user, save as saveEco, cooldown } from '../lib/eco.js';
import { take, fill } from '../lib/charpool.js';
import { coins, nf } from '../lib/fmt.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';

// Ficha decorada de la waifu que sale en .rw
import { randomWaifu } from '../lib/waifusrc.js';
import { sendImg } from '../lib/imgsend.js';

const RARE = { 'Común': '⚪', 'Raro': '🔵', 'Épico': '🟣', 'Legendario': '🟡' };
const fichaWaifu = (c, { claimed = false } = {}) => [
  `✦ *GACHA* · ${RARE[c.rarity] || '⚪'} ${c.rarity}`,
  '',
  `❀ *${c.name}*`,
  `> ✎ Anime: *${c.anime || '—'}*`,
  `> ✎ Género: *${c.gender || '—'}*`,
  `> ✎ Favoritos: *${(c.fav || 0).toLocaleString('es')}*`,
  `> ✎ Valor: *${coins(c.value)}*`,
  `> ✎ Estado: *${claimed ? 'reclamada' : 'libre'}*`,
  c.desc ? `\n${c.desc}${c.desc.length >= 220 ? '…' : ''}` : '',
  '',
  claimed ? '' : '> ✎ Responde a este mensaje con *claim* para quedártela',
].filter((l) => l !== '' || true).join('\n').replace(/\n{3,}/g, '\n\n');

const G = (uid) => (db.gacha.data.users[uid] ||= { chars: [], lastRoll: 0 });
const rolls = new Map(); // id del mensaje -> { c, t }
const lastBy = new Map(); // uid -> { c, t }
fill().catch(() => {});

export default [
  {
    name: 'roll', aliases: ['rw', 'tirar'], cat: 'gacha', usage: '', desc: 'Invoca un personaje al azar (cada 90 s)',
    run: async (ctx) => {
      try {
        const g = G(ctx.uid);
        const wait = g.lastRoll + 90e3 - Date.now();
        if (wait > 0) throw new CmdError(`Espera ${Math.ceil(wait / 1000)} s para volver a tirar.`, 'GACHA');
        const c = await randomWaifu();
        g.lastRoll = Date.now(); db.gacha.save();
        const texto = fichaWaifu(c);
        let sent;
        try {
          sent = c.img
            ? await sendImg(ctx, c.img, texto, { quoted: ctx.m })
            : await ctx.send({ text: texto }, { quoted: ctx.m });
        } catch {
          sent = await ctx.send({ text: texto }, { quoted: ctx.m });
        }
        const e = { c, t: Date.now() };
        if (sent?.key?.id) { rolls.set(sent.key.id, e); if (rolls.size > 300) rolls.delete(rolls.keys().next().value); }
        lastBy.set(ctx.uid, e);
      } catch (err) {
        if (err.user) throw err;
        await ctx.send({ text: `✦ Error en .rw\n> ✎ ${String(err?.message || err).slice(0, 160)}` }, { quoted: ctx.m });
      }
    },
  },
  {
    name: 'claim', aliases: ['c', 'reclamar'], prefixOnly: ['c'], cat: 'gacha', usage: '(responde a un roll)', desc: 'Reclama el personaje invocado',
    run: async (ctx) => {
      const e = (ctx.quoted?.id && rolls.get(ctx.quoted.id)) || lastBy.get(ctx.uid);
      if (!e || Date.now() - e.t > 5 * 60e3) throw new CmdError('No hay nada que reclamar. Haz un roll primero.', 'GACHA');
      if (db.gacha.data.claimed[e.c.id]) throw new CmdError('Ese personaje ya tiene dueño.', 'GACHA');
      db.gacha.data.claimed[e.c.id] = ctx.uid;
      G(ctx.uid).chars.push({ id: e.c.id, name: e.c.name, img: e.c.img, rarity: e.c.rarity, value: e.c.value });
      db.gacha.save();
      await ctx.card({ title: 'Reclamado', rows: [['Personaje', e.c.name], ['Rareza', e.c.rarity], ['Valor', coins(e.c.value)]] });
    },
  },
  {
    name: 'harem', aliases: ['coleccion', 'mispj'], cat: 'gacha', usage: '[@usuario]', desc: 'Tu colección de personajes',
    run: async (ctx) => {
      const t = ctx.target(); const g = G(t ? num(t) : ctx.uid);
      if (!g.chars.length) throw new CmdError('Colección vacía. Usa roll y claim.', 'GACHA');
      const list = g.chars.slice(0, 40).map((c, i) => `│ ✦ *${i + 1}.* ${c.name} ── ${c.rarity}`).join('\n');
      await ctx.card({ title: 'Colección', rows: [['Personajes', g.chars.length], ['Valor total', coins(g.chars.reduce((a, c) => a + c.value, 0))]], body: list, mentions: t ? [t] : [] });
    },
  },
  {
    name: 'vender', aliases: ['sell'], cat: 'gacha', usage: '<número>', desc: 'Vende un personaje por el 70% de su valor',
    run: async (ctx) => {
      const g = G(ctx.uid); const i = Number(ctx.args[0]) - 1;
      if (!Number.isInteger(i) || !g.chars[i]) throw usageErr('Indica el número de tu colección.');
      const [c] = g.chars.splice(i, 1); delete db.gacha.data.claimed[c.id];
      const gain = Math.floor(c.value * 0.7); user(ctx.uid, ctx.pushName).cash += gain; saveEco(); db.gacha.save();
      await ctx.card({ title: 'Venta', rows: [['Vendiste', c.name], ['Ganaste', coins(gain)]] });
    },
  },
  {
    name: 'regalar', aliases: ['givechar'], cat: 'gacha', usage: '@usuario <número>', desc: 'Regala un personaje a otro usuario',
    run: async (ctx) => {
      const t = ctx.target(); const g = G(ctx.uid);
      const i = Number(ctx.args.find((a) => /^\d{1,3}$/.test(a))) - 1;
      if (!t || !g.chars[i]) throw usageErr('Menciona a alguien e indica el número.');
      if (num(t) === ctx.uid) throw new CmdError('No puedes regalártelo a ti mismo.');
      const [c] = g.chars.splice(i, 1); G(num(t)).chars.push(c); db.gacha.data.claimed[c.id] = num(t); db.gacha.save();
      await ctx.card({ title: 'Regalo', rows: [['Personaje', c.name], ['Para', `@${num(t)}`]], mentions: [t] });
    },
  },
];
