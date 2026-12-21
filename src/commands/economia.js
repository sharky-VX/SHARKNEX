import { db } from '../lib/db.js';
import { user, save, cooldown, amount } from '../lib/eco.js';
import { coins, nf } from '../lib/fmt.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';

const HOUR = 3600e3;
const rnd = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const JOBS = ['limpiaste una mansión de Victoria Housekeeping', 'repartiste dulces por Nueva Eridu', 'cuidaste la caja de una tienda de video', 'ordenaste un almacén entero', 'sacaste a pasear a unos Bangboo', 'reparaste una tele vieja', 'sirviste té en una reunión muy tensa'];
const SYM = ['◆', '♠', '♥', '♣', '☾', '★'];

export default [
  {
    name: 'balance', aliases: ['bal', 'cartera', 'saldo'], cat: 'economia', usage: '[@usuario]', desc: 'Tu dinero en mano y en el banco',
    run: async (ctx) => {
      const t = ctx.target(); const id = t ? num(t) : ctx.uid;
      const u = user(id, t ? undefined : ctx.pushName);
      await ctx.card({ title: 'Balance', rows: [['Usuario', t ? `@${num(t)}` : ctx.pushName || id], ['Cartera', coins(u.cash)], ['Banco', coins(u.bank)], ['Total', coins(u.cash + u.bank)]], mentions: t ? [t] : [] });
    },
  },
  {
    name: 'daily', aliases: ['diario', 'regalo'], cat: 'economia', usage: '', desc: 'Recompensa diaria con racha',
    run: async (ctx) => {
      const u = user(ctx.uid, ctx.pushName);
      cooldown(u.lastDaily, 24 * HOUR);
      u.streak = Date.now() - u.lastDaily < 48 * HOUR ? Math.min(u.streak + 1, 14) : 1;
      const reward = rnd(400, 700) + u.streak * 60;
      u.cash += reward; u.lastDaily = Date.now(); save();
      await ctx.card({ title: 'Diario', rows: [['Ganaste', coins(reward)], ['Racha', `${u.streak} día${u.streak > 1 ? 's' : ''}`], ['Cartera', coins(u.cash)]] });
    },
  },
  {
    name: 'work', aliases: ['trabajar', 'w'], prefixOnly: ['w'], cat: 'economia', usage: '', desc: 'Trabaja y gana monedas (cada 10 min)',
    run: async (ctx) => {
      const u = user(ctx.uid, ctx.pushName);
      cooldown(u.lastWork, 10 * 60e3);
      const gain = Math.round(rnd(120, 420) * 1.7);
      u.cash += gain; u.lastWork = Date.now(); save();
      await ctx.card({ title: 'Trabajo', body: `Hoy ${JOBS[rnd(0, JOBS.length - 1)]}.`, rows: [['Pago', coins(gain)], ['Cartera', coins(u.cash)]], foot: 'Esto cuenta como horas extra, ¿verdad?' });
    },
  },
  {
    name: 'depositar', aliases: ['dep', 'deposit'], cat: 'economia', usage: '<cantidad | all>', desc: 'Guarda monedas en el banco',
    run: async (ctx) => {
      const u = user(ctx.uid, ctx.pushName); const n = amount(ctx.args[0], u.cash);
      u.cash -= n; u.bank += n; save();
      await ctx.card({ title: 'Depósito', rows: [['Depositaste', coins(n)], ['Banco', coins(u.bank)]] });
    },
  },
  {
    name: 'retirar', aliases: ['ret', 'withdraw'], cat: 'economia', usage: '<cantidad | all>', desc: 'Saca monedas del banco',
    run: async (ctx) => {
      const u = user(ctx.uid, ctx.pushName); const n = amount(ctx.args[0], u.bank);
      u.bank -= n; u.cash += n; save();
      await ctx.card({ title: 'Retiro', rows: [['Retiraste', coins(n)], ['Cartera', coins(u.cash)]] });
    },
  },
  {
    name: 'transferir', aliases: ['dar', 'pay', 'pagar'], cat: 'economia', usage: '@usuario <cantidad>', desc: 'Envía monedas a otro usuario',
    run: async (ctx) => {
      const t = ctx.target();
      if (!t) throw usageErr('Menciona o responde a quién le envías.');
      if (num(t) === ctx.uid) throw new CmdError('No puedes enviarte monedas a ti mismo.');
      const u = user(ctx.uid, ctx.pushName); const n = amount(ctx.args.find((a) => /^[\d.,]+$|^all$/i.test(a)), u.cash);
      u.cash -= n; user(num(t)).cash += n; save();
      await ctx.card({ title: 'Transferencia', rows: [['Enviaste', coins(n)], ['Para', `@${num(t)}`], ['Te quedan', coins(u.cash)]], mentions: [t] });
    },
  },
  {
    name: 'slot', aliases: ['tragamonedas'], cat: 'economia', usage: '<apuesta>', desc: 'Tragamonedas: pareja x1.8, trío x6',
    run: async (ctx) => {
      const u = user(ctx.uid, ctx.pushName); const bet = amount(ctx.args[0], u.cash, 'apuesta');
      if (bet < 10 || bet > 100000) throw new CmdError('La apuesta va de 10 a 100.000.');
      const r = [0, 0, 0].map(() => SYM[rnd(0, SYM.length - 1)]);
      const uniq = new Set(r).size;
      let mult = 0;
      if (uniq === 1) mult = r[0] === '★' ? 12 : 6; else if (uniq === 2) mult = 1.8;
      const prize = Math.floor(bet * mult);
      u.cash += prize - bet; save();
      await ctx.card({ title: 'Slot', body: `│ ${r.join('  ┃  ')} │`, rows: [['Apuesta', coins(bet)], ['Resultado', prize ? `ganas ${coins(prize)}` : 'pierdes todo'], ['Cartera', coins(u.cash)]] });
    },
  },
  {
    name: 'cf', aliases: ['coinflip', 'moneda', 'apostar'], cat: 'economia', usage: '<apuesta> <cara|cruz>', desc: 'Cara o cruz, pagas el doble si aciertas',
    run: async (ctx) => {
      const side = ctx.args.find((a) => /^(cara|cruz)$/i.test(a))?.toLowerCase();
      const u = user(ctx.uid, ctx.pushName); const bet = amount(ctx.args.find((a) => a !== side), u.cash, 'apuesta');
      if (!side) throw usageErr('Elige cara o cruz.');
      if (bet < 10 || bet > 100000) throw new CmdError('La apuesta va de 10 a 100.000.');
      const win = Math.random() < 0.48;
      const out = win ? side : side === 'cara' ? 'cruz' : 'cara';
      u.cash += win ? bet : -bet; save();
      await ctx.card({ title: 'Moneda', rows: [['Elegiste', side], ['Salió', out], ['Resultado', win ? `ganas ${coins(bet)}` : `pierdes ${coins(bet)}`], ['Cartera', coins(u.cash)]] });
    },
  },
  {
    name: 'baltop', aliases: ['top', 'ranking', 'leaderboard'], cat: 'economia', usage: '', desc: 'Los 10 más ricos del bot',
    run: async (ctx) => {
      const list = Object.entries(db.eco.data.users).map(([id, u]) => ({ id, name: u.name || `+${id.slice(-4)}`, t: u.cash + u.bank })).sort((a, b) => b.t - a.t).slice(0, 10);
      if (!list.length) throw new CmdError('Todavía nadie tiene monedas.');
      await ctx.send({ text: `❀ *Top ricos*\n${list.map((e, i) => `> ✎ *${i + 1}.* ${e.name}: *${coins(e.t)}*`).join('\n')}` }, { quoted: ctx.m });
    },
  },
];
