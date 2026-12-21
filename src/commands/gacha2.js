import { db } from '../lib/db.js';
import { user, save as saveEco } from '../lib/eco.js';
import { take } from '../lib/charpool.js';
import { coins, clip } from '../lib/fmt.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';

const G = (uid) => (db.gacha.data.users[uid] ||= { chars: [], lastRoll: 0 });
const SHOP_TTL = 6 * 3600e3;
const SOBRE_PRICE = 800;

async function shop() {
  const s = (db.gacha.data.shop ||= { at: 0, items: [] });
  if (Date.now() - s.at > SHOP_TTL || !s.items.length) {
    const items = [];
    for (let i = 0; i < 6; i++) { const c = await take(new Set(Object.keys(db.gacha.data.claimed))); if (c) items.push({ ...c, price: Math.round(c.value * 1.3) }); }
    s.items = items; s.at = Date.now(); db.gacha.save();
  }
  return s;
}

export default [
  {
    name: 'tienda', aliases: ['shop', 'waifushop'], cat: 'gacha', usage: '', desc: 'Tienda de waifus (se renueva cada 6 h)',
    run: async (ctx) => {
      const s = await shop();
      if (!s.items.length) throw new CmdError('La tienda está vacía ahora mismo. Intenta más tarde.', 'TIENDA');
      const lista = s.items.map((c, i) => `> ✎ *${i + 1}.* ${clip(c.name, 30)} · ${c.rarity} · ${coins(c.price)}`).join('\n');
      await ctx.send({ text: `✦ TIENDA DE WAIFUS\n\n${lista}\n\n> ✎ Compra con *.comprar <número>*` }, { quoted: ctx.m });
    },
  },
  {
    name: 'comprar', aliases: ['buy'], cat: 'gacha', usage: '<número>', desc: 'Compra una waifu de la tienda',
    run: async (ctx) => {
      const s = await shop();
      const i = Number(ctx.args[0]) - 1;
      const c = s.items[i];
      if (!Number.isInteger(i) || !c) throw usageErr('Elige un número de la tienda (.tienda).');
      const u = user(ctx.uid, ctx.pushName);
      if (u.cash < c.price) throw new CmdError(`Te faltan ${coins(c.price - u.cash)}.`, 'COMPRAR');
      u.cash -= c.price; saveEco();
      G(ctx.uid).chars.push({ id: c.id, name: c.name, img: c.img, rarity: c.rarity, value: c.value });
      db.gacha.data.claimed[c.id] = ctx.uid;
      s.items.splice(i, 1); db.gacha.save();
      await ctx.send({ image: { url: c.img }, caption: `✦ COMPRADA\n\n> ✎ ${c.name}\n> ✎ Rareza: *${c.rarity}*\n> ✎ Pagaste: *${coins(c.price)}*` }, { quoted: ctx.m });
    },
  },
  {
    name: 'sobre', aliases: ['pack', 'sobrewaifu'], cat: 'gacha', usage: '', desc: `Sobre de 3 waifus (${coins(SOBRE_PRICE)})`,
    run: async (ctx) => {
      const u = user(ctx.uid, ctx.pushName);
      if (u.cash < SOBRE_PRICE) throw new CmdError(`El sobre cuesta ${coins(SOBRE_PRICE)}.`, 'SOBRE');
      u.cash -= SOBRE_PRICE; saveEco();
      const got = [];
      for (let k = 0; k < 3; k++) {
        const c = await take(new Set(Object.keys(db.gacha.data.claimed)));
        if (!c) continue;
        got.push(c);
        G(ctx.uid).chars.push({ id: c.id, name: c.name, img: c.img, rarity: c.rarity, value: c.value });
        db.gacha.data.claimed[c.id] = ctx.uid;
      }
      db.gacha.save();
      if (!got.length) { u.cash += SOBRE_PRICE; saveEco(); throw new CmdError('No pude abrir el sobre. Te devolví las monedas.', 'SOBRE'); }
      const best = [...got].sort((a, b) => b.value - a.value)[0];
      await ctx.send({ image: { url: best.img }, caption: `✦ SOBRE ABIERTO\n\n${got.map((c) => `> ✎ ${clip(c.name, 30)} · ${c.rarity}`).join('\n')}` }, { quoted: ctx.m });
    },
  },
  {
    name: 'intercambiar', aliases: ['trade'], cat: 'gacha', usage: '@usuario <tu número> <su número>', desc: 'Cambia una waifu tuya por una de otra persona',
    run: async (ctx) => {
      const t = ctx.target();
      if (!t) throw usageErr('Menciona a la persona. Ej: .intercambiar @usuario 2 5');
      const nums = ctx.args.filter((a) => /^\d+$/.test(a)).map(Number);
      const [mine, theirs] = nums;
      const A = G(ctx.uid); const B = G(num(t));
      if (!mine || !theirs || !A.chars[mine - 1] || !B.chars[theirs - 1]) throw usageErr('Revisa los números de tu colección y la suya.');
      const [x] = A.chars.splice(mine - 1, 1); const [y] = B.chars.splice(theirs - 1, 1);
      A.chars.push(y); B.chars.push(x);
      db.gacha.data.claimed[y.id] = ctx.uid; db.gacha.data.claimed[x.id] = num(t);
      db.gacha.save();
      await ctx.send({ text: `✦ INTERCAMBIO\n\n> ✎ @${ctx.uid} recibió *${y.name}*\n> ✎ @${num(t)} recibió *${x.name}*`, mentions: [`${ctx.uid}@s.whatsapp.net`, t] }, { quoted: ctx.m });
    },
  },
  {
    name: 'favorito', aliases: ['favwaifu', 'principal'], cat: 'gacha', usage: '<número>', desc: 'Pon una waifu como tu favorita (se muestra primero)',
    run: async (ctx) => {
      const A = G(ctx.uid); const i = Number(ctx.args[0]) - 1;
      if (!Number.isInteger(i) || !A.chars[i]) throw usageErr('Elige un número de tu colección (.harem).');
      const [c] = A.chars.splice(i, 1); A.chars.unshift(c); db.gacha.save();
      await ctx.card({ title: 'Favorita', rows: [['Waifu', c.name], ['Rareza', c.rarity]] });
    },
  },
  {
    name: 'mazo', aliases: ['topwaifus', 'mejores'], cat: 'gacha', usage: '', desc: 'Tus 10 waifus de mayor valor',
    run: async (ctx) => {
      const A = G(ctx.uid);
      if (!A.chars.length) throw new CmdError('Aún no tienes waifus. Usa .rw o .sobre.', 'MAZO');
      const top = [...A.chars].sort((a, b) => b.value - a.value).slice(0, 10);
      await ctx.send({ text: `✦ TU MAZO\n\n${top.map((c, i) => `> ✎ *${i + 1}.* ${clip(c.name, 30)} · ${c.rarity} · ${coins(c.value)}`).join('\n')}` }, { quoted: ctx.m });
    },
  },
];
