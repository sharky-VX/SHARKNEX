import { db } from '../lib/db.js';
import { user, save, cooldown } from '../lib/eco.js';
import { coins } from '../lib/fmt.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';

const rnd = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const H = 3600e3, M = 60e3;
const card = (ctx, title, rows) => ctx.card({ title, rows, foot: false });
const bank = (u) => { u.loan ??= 0; u.card ??= { limit: 3000, debt: 0 }; return u; };

// ── trabajos (ganancia fija por rango, cooldown propio) ──
const WORK = [
  ['cazar', 20, 100, 400, 'Sales de caza y vendes lo que traes'],
  ['mendigar', 5, 10, 80, 'Pides en la esquina (a veces no te dan nada)', 0.8],
  ['vender', 15, 150, 500, 'Vendes cosas viejas en el mercado'],
  ['reparar', 25, 200, 600, 'Reparas aparatos del barrio'],
  ['cocinar', 20, 150, 450, 'Cocinas para un restaurante'],
  ['programar', 45, 500, 1200, 'Haces un script para un cliente'],
  ['repartir', 12, 80, 300, 'Repartes paquetes en moto'],
  ['ayudar', 30, 300, 700, 'Ayudas en un refugio de animales'],
  ['limpiar', 10, 60, 200, 'Limpias oficinas'],
  ['tocar', 15, 100, 400, 'Tocas en la calle y te dejan propinas'],
  ['estudiar', 60, 400, 900, 'Tomas un curso y te pagan el certificado'],
];
// ── crimen (ganas o pierdes) ──
const CRIME = [
  ['estafa', 40, 0.35, 400, 1200, 200, 500, 'Estafas a un turista'],
  ['contrabando', 60, 0.4, 800, 2500, 500, 900, 'Llevas mercancía sin declarar'],
  ['hackear', 120, 0.3, 2000, 5000, 1000, 2000, 'Entras a una base de datos ajena'],
];

const defs = [];
for (const [n, cd, min, max, desc, chance = 1] of WORK) {
  defs.push({ name: n, cat: 'economia', usage: '', desc, run: async (ctx) => {
    const u = bank(user(ctx.uid, ctx.pushName)); const key = `w_${n}`;
    cooldown(u[key] || 0, cd * M);
    u[key] = Date.now();
    const ok = Math.random() < chance; const gain = ok ? rnd(min, max) : 0;
    u.cash += gain; save();
    await card(ctx, n[0].toUpperCase() + n.slice(1), [['Resultado', ok ? `ganaste ${coins(gain)}` : 'no te pagaron hoy'], ['Cartera', coins(u.cash)]]);
  } });
}
for (const [n, cd, chance, gmin, gmax, lmin, lmax, desc] of CRIME) {
  defs.push({ name: n, cat: 'economia', usage: '', desc: `Arriesgado: ${desc}`, run: async (ctx) => {
    const u = bank(user(ctx.uid, ctx.pushName)); const key = `c_${n}`;
    cooldown(u[key] || 0, cd * M); u[key] = Date.now();
    const ok = Math.random() < chance;
    const amt = ok ? rnd(gmin, gmax) : Math.min(u.cash, rnd(lmin, lmax));
    u.cash += ok ? amt : -amt; save();
    await card(ctx, n[0].toUpperCase() + n.slice(1), [['Resultado', ok ? `ganaste ${coins(amt)}` : `te multaron ${coins(amt)}`], ['Cartera', coins(u.cash)]]);
  } });
}
// ── juegos ──
const bet = (ctx, n) => { const u = bank(user(ctx.uid, ctx.pushName)); if (!Number.isInteger(n) || n < 10) throw usageErr('Apuesta al menos 10 coins.'); if (u.cash < n) throw new CmdError('No tienes esa cantidad en la cartera.', 'APUESTA'); return u; };
defs.push({ name: 'adivina', cat: 'economia', usage: '<1-10> <cantidad>', desc: 'Adivina el número del 1 al 10 (x5 si aciertas)', run: async (ctx) => {
  const g = Number(ctx.args[0]); const n = Number(ctx.args[1]); const u = bet(ctx, n);
  if (!Number.isInteger(g) || g < 1 || g > 10) throw usageErr('Elige un número del 1 al 10.');
  const r = rnd(1, 10); const win = r === g; u.cash += win ? n * 4 : -n; save();
  await card(ctx, 'Adivina', [['Salió', r], ['Resultado', win ? `ganas ${coins(n * 4)}` : `pierdes ${coins(n)}`], ['Cartera', coins(u.cash)]]);
} });
defs.push({ name: 'ppt', cat: 'economia', usage: '<piedra|papel|tijera> <cantidad>', desc: 'Piedra, papel o tijera contra el bot (x2)', run: async (ctx) => {
  const op = (ctx.args[0] || '').toLowerCase(); const n = Number(ctx.args[1]); const u = bet(ctx, n);
  const ops = ['piedra', 'papel', 'tijera'];
  if (!ops.includes(op)) throw usageErr('Usa: piedra, papel o tijera.');
  const b = ops[rnd(0, 2)]; const win = (op === 'piedra' && b === 'tijera') || (op === 'papel' && b === 'piedra') || (op === 'tijera' && b === 'papel');
  const tie = op === b; u.cash += win ? n : tie ? 0 : -n; save();
  await card(ctx, 'Piedra, papel o tijera', [['Tú', op], ['Bot', b], ['Resultado', tie ? 'empate' : win ? `ganas ${coins(n)}` : `pierdes ${coins(n)}`]]);
} });
defs.push({ name: 'mayormenor', aliases: ['hilo'], cat: 'economia', usage: '<mayor|menor> <cantidad>', desc: 'Adivina si la siguiente carta es mayor o menor', run: async (ctx) => {
  const g = (ctx.args[0] || '').toLowerCase(); const n = Number(ctx.args[1]); const u = bet(ctx, n);
  if (!['mayor', 'menor'].includes(g)) throw usageErr('Usa mayor o menor.');
  const a = rnd(1, 13); let b = rnd(1, 13); while (b === a) b = rnd(1, 13);
  const win = g === 'mayor' ? b > a : b < a; u.cash += win ? n : -n; save();
  await card(ctx, 'Mayor o menor', [['Carta', a], ['Siguiente', b], ['Resultado', win ? `ganas ${coins(n)}` : `pierdes ${coins(n)}`], ['Cartera', coins(u.cash)]]);
} });
defs.push({ name: 'sorteo', aliases: ['raffle'], cat: 'economia', usage: '', desc: 'Sorteo gratis cada hora (1 % de premio mayor)', run: async (ctx) => {
  const u = bank(user(ctx.uid, ctx.pushName)); cooldown(u.lastSorteo || 0, H); u.lastSorteo = Date.now();
  const jack = Math.random() < 0.01; const gain = jack ? 10000 : rnd(0, 500); u.cash += gain; save();
  await card(ctx, 'Sorteo', [['Premio', jack ? '¡PREMIO MAYOR!' : coins(gain)], ['Cartera', coins(u.cash)]]);
} });
defs.push({ name: 'loteria', aliases: ['lotto'], cat: 'economia', usage: '<1-99>', desc: 'Lotería: 50 coins por número, x50 si sale', run: async (ctx) => {
  const g = Number(ctx.args[0]); const u = bet(ctx, 50);
  if (!Number.isInteger(g) || g < 1 || g > 99) throw usageErr('Elige un número del 1 al 99.');
  const r = rnd(1, 99); const win = r === g; u.cash += win ? 2450 : -50; save();
  await card(ctx, 'Lotería', [['Salió', r], ['Resultado', win ? '¡ganaste 2.450 coins!' : 'pierdes 50 coins'], ['Cartera', coins(u.cash)]]);
} });
// ── finanzas y ranking ──
defs.push({ name: 'intereses', aliases: ['interes'], cat: 'economia', usage: '', desc: 'Cobra el 1 % de tu banco (cada 24 h)', run: async (ctx) => {
  const u = bank(user(ctx.uid, ctx.pushName)); cooldown(u.lastInt || 0, 24 * H);
  const gain = Math.floor(u.bank * 0.01); u.bank += gain; u.lastInt = Date.now(); save();
  await card(ctx, 'Intereses', [['Ganaste', coins(gain)], ['Banco', coins(u.bank)]]);
} });
defs.push({ name: 'bonoamigo', aliases: ['regalito'], cat: 'economia', usage: '@usuario', desc: 'Regala 100 coins a un amigo (cada 1 h)', run: async (ctx) => {
  const t = ctx.target(); if (!t) throw usageErr('Menciona a tu amigo.');
  if (num(t) === ctx.uid) throw new CmdError('No te puedes regalar a ti mismo.', 'BONO');
  const u = bank(user(ctx.uid, ctx.pushName)); cooldown(u.lastBono || 0, H);
  if (u.cash < 100) throw new CmdError('Necesitas 100 coins en la cartera.', 'BONO');
  u.lastBono = Date.now(); u.cash -= 100; user(num(t)).cash += 100; save();
  await ctx.card({ title: 'Regalo', rows: [['Para', `@${num(t)}`], ['Monto', coins(100)]], mentions: [t], foot: false });
} });
defs.push({ name: 'riqueza', aliases: ['neto', 'patrimonio'], cat: 'economia', usage: '[@usuario]', desc: 'Tu patrimonio (cartera + banco - deuda)', run: async (ctx) => {
  const t = ctx.target(); const id = t ? num(t) : ctx.uid; const u = bank(user(id, ctx.pushName));
  await card(ctx, 'Patrimonio', [['Cartera', coins(u.cash)], ['Banco', coins(u.bank)], ['Deudas', coins((u.loan || 0) + (u.card?.debt || 0))], ['Neto', coins(u.cash + u.bank - (u.loan || 0) - (u.card?.debt || 0))]]);
} });
const topBy = (fn, title) => async (ctx) => {
  const rows = Object.entries(db.eco.data.users).map(([id, u]) => [u.name || `+${id.slice(-4)}`, fn(u)]).filter((r) => r[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 10);
  if (!rows.length) throw new CmdError('Todavía no hay datos.', 'TOP');
  await ctx.send({ text: `✦ ${title}\n\n${rows.map(([n, v], i) => `> ✎ *${i + 1}.* ${n}: ${coins(v)}`).join('\n')}` }, { quoted: ctx.m });
};
defs.push({ name: 'topbanco', cat: 'economia', usage: '', desc: 'Los 10 con más dinero en el banco', run: topBy((u) => u.bank || 0, 'TOP BANCO') });
defs.push({ name: 'topcartera', cat: 'economia', usage: '', desc: 'Los 10 con más dinero en la cartera', run: topBy((u) => u.cash || 0, 'TOP CARTERA') });
defs.push({ name: 'deudores', cat: 'economia', usage: '', desc: 'Los 10 con más deudas', run: topBy((u) => (u.loan || 0) + (u.card?.debt || 0), 'TOP DEUDORES') });

export default defs.map((d) => ({ aliases: [], ...d }));
