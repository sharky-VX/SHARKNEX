import { db } from '../lib/db.js';
import { user, save, cooldown } from '../lib/eco.js';
import { coins } from '../lib/fmt.js';
import { usageErr, CmdError } from '../lib/errors.js';

// Multiplicador de ganancias: +70 % en trabajo, diario, minar, pescar, etc.
const BOOST = 1.7;
const boost = (n) => Math.round(n * BOOST);
const rnd = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const HOUR = 3600e3;
const card = (ctx, title, rows, body) => ctx.card({ title, rows, body, foot: false });
const bank = (u) => { u.loan ??= 0; u.card ??= { limit: 3000, debt: 0 }; return u; };

export default [
  {
    name: 'banco', aliases: ['bank', 'depositos'], cat: 'economia', usage: '', desc: 'Tu banco: cartera, banco, deuda y tarjeta',
    run: async (ctx) => {
      const u = bank(user(ctx.uid, ctx.pushName));
      await card(ctx, 'Banco', [['Cartera', coins(u.cash)], ['Banco', coins(u.bank)], ['Préstamo', coins(u.loan)], ['Tarjeta (deuda)', coins(u.card.debt)], ['Límite de tarjeta', coins(u.card.limit)]]);
    },
  },
  {
    name: 'prestamo', aliases: ['loan'], cat: 'economia', usage: '<cantidad>', desc: 'Pide un préstamo (10 % de interés)',
    run: async (ctx) => {
      const n = Number(ctx.args[0]);
      if (!Number.isInteger(n) || n < 100 || n > 5000) throw usageErr('Pide entre 100 y 5000 coins.');
      const u = bank(user(ctx.uid, ctx.pushName));
      if (u.loan > 0) throw new CmdError('Ya tienes un préstamo. Págalo primero con .pagarprestamo', 'PRESTAMO');
      u.loan = Math.round(n * 1.1); u.cash += n; save();
      await card(ctx, 'Préstamo', [['Recibiste', coins(n)], ['Debes', coins(u.loan)], ['Cartera', coins(u.cash)]]);
    },
  },
  {
    name: 'pagarprestamo', aliases: ['payloan'], cat: 'economia', usage: '', desc: 'Paga tu préstamo',
    run: async (ctx) => {
      const u = bank(user(ctx.uid, ctx.pushName));
      if (!u.loan) throw new CmdError('No tienes préstamos.', 'PRESTAMO');
      const pay = Math.min(u.loan, u.cash);
      if (!pay) throw new CmdError('No tienes coins en la cartera.', 'PRESTAMO');
      u.cash -= pay; u.loan -= pay; save();
      await card(ctx, 'Préstamo', [['Pagaste', coins(pay)], ['Debes todavía', coins(u.loan)]]);
    },
  },
  {
    name: 'tarjeta', aliases: ['card', 'tarjetacredito'], cat: 'economia', usage: '<gastar|pagar> <cantidad>', desc: 'Tarjeta de crédito (límite 3000)',
    run: async (ctx) => {
      const u = bank(user(ctx.uid, ctx.pushName));
      const op = (ctx.args[0] || '').toLowerCase(); const n = Number(ctx.args[1]);
      if (!['gastar', 'pagar'].includes(op) || !Number.isInteger(n) || n <= 0) {
        return card(ctx, 'Tarjeta', [['Deuda', coins(u.card.debt)], ['Límite', coins(u.card.limit)]], 'Usa .tarjeta gastar <cantidad> o .tarjeta pagar <cantidad>');
      }
      if (op === 'gastar') {
        if (u.card.debt + n > u.card.limit) throw new CmdError(`Pasas el límite. Te quedan ${coins(u.card.limit - u.card.debt)}.`, 'TARJETA');
        u.card.debt += n; u.cash += n; save();
        return card(ctx, 'Tarjeta', [['Gastaste', coins(n)], ['Deuda', coins(u.card.debt)]]);
      }
      const pay = Math.min(n, u.cash, u.card.debt);
      if (!pay) throw new CmdError('No hay nada que pagar o no tienes coins.', 'TARJETA');
      u.cash -= pay; u.card.debt -= pay; save();
      await card(ctx, 'Tarjeta', [['Pagaste', coins(pay)], ['Deuda', coins(u.card.debt)]]);
    },
  },
  {
    name: 'minar', aliases: ['mine'], cat: 'economia', usage: '', desc: 'Mina coins (cada 15 min)',
    run: async (ctx) => {
      const u = bank(user(ctx.uid, ctx.pushName)); cooldown(u.lastMine || 0, 15 * 60e3);
      const gain = boost(rnd(80, 260)); u.cash += gain; u.lastMine = Date.now(); save();
      await card(ctx, 'Minería', [['Minaste', coins(gain)], ['Cartera', coins(u.cash)]]);
    },
  },
  {
    name: 'pescar', aliases: ['fish'], cat: 'economia', usage: '', desc: 'Pesca y vende (cada 10 min)',
    run: async (ctx) => {
      const u = bank(user(ctx.uid, ctx.pushName)); cooldown(u.lastFish || 0, 10 * 60e3);
      const pez = ['sardina', 'atún', 'tiburón', 'pulpo', 'bota vieja'][rnd(0, 4)];
      const gain = pez === 'bota vieja' ? 0 : boost(rnd(50, 300)); u.cash += gain; u.lastFish = Date.now(); save();
      await card(ctx, 'Pesca', [['Pescaste', pez], ['Ganaste', coins(gain)], ['Cartera', coins(u.cash)]]);
    },
  },
  {
    name: 'inversion', aliases: ['invertir', 'invest'], cat: 'economia', usage: '<cantidad>', desc: 'Invierte: puede ganar o perder (-30 % a +90 %)',
    run: async (ctx) => {
      const u = bank(user(ctx.uid, ctx.pushName)); const n = Number(ctx.args[0]);
      if (!Number.isInteger(n) || n < 50) throw usageErr('Invierte al menos 50 coins.');
      if (u.cash < n) throw new CmdError('No tienes esa cantidad en la cartera.', 'INVERSION');
      cooldown(u.lastInvest || 0, HOUR / 2);
      const pct = rnd(-30, 90) / 100; const diff = Math.round(n * pct);
      u.cash += diff; u.lastInvest = Date.now(); save();
      await card(ctx, 'Inversión', [['Invertiste', coins(n)], ['Resultado', `${pct >= 0 ? '+' : ''}${Math.round(pct * 100)} %`], ['Cartera', coins(u.cash)]]);
    },
  },
  {
    name: 'dados', aliases: ['dice2'], cat: 'economia', usage: '<cantidad>', desc: 'Apuesta con dos dados (doble si ganas)',
    run: async (ctx) => {
      const u = bank(user(ctx.uid, ctx.pushName)); const n = Number(ctx.args[0]);
      if (!Number.isInteger(n) || n < 10) throw usageErr('Apuesta al menos 10 coins.');
      if (u.cash < n) throw new CmdError('No tienes esa cantidad en la cartera.', 'DADOS');
      const a = rnd(1, 6); const b = rnd(1, 6); const win = a + b >= 8;
      u.cash += win ? n : -n; save();
      await card(ctx, 'Dados', [['Salió', `${a} + ${b} = ${a + b}`], ['Resultado', win ? `ganas ${coins(n)}` : `pierdes ${coins(n)}`], ['Cartera', coins(u.cash)]]);
    },
  },
  {
    name: 'ruleta', aliases: ['roulette'], cat: 'economia', usage: '<rojo|negro|verde> <cantidad>', desc: 'Ruleta de colores (verde paga x10)',
    run: async (ctx) => {
      const u = bank(user(ctx.uid, ctx.pushName));
      const color = (ctx.args[0] || '').toLowerCase(); const n = Number(ctx.args[1]);
      if (!['rojo', 'negro', 'verde'].includes(color) || !Number.isInteger(n) || n < 10) throw usageErr('Usa: .ruleta rojo|negro|verde <cantidad>');
      if (u.cash < n) throw new CmdError('No tienes esa cantidad en la cartera.', 'RULETA');
      const r = Math.random(); const salio = r < 0.03 ? 'verde' : r < 0.515 ? 'rojo' : 'negro';
      const mult = salio === color ? (color === 'verde' ? 10 : 2) : 0;
      u.cash += mult ? n * (mult - 1) : -n; save();
      await card(ctx, 'Ruleta', [['Salió', salio], ['Resultado', mult ? `ganas ${coins(n * (mult - 1))}` : `pierdes ${coins(n)}`], ['Cartera', coins(u.cash)]]);
    },
  },
  {
    name: 'mensual', aliases: ['monthly'], cat: 'economia', usage: '', desc: 'Recompensa mensual grande',
    run: async (ctx) => {
      const u = bank(user(ctx.uid, ctx.pushName)); cooldown(u.lastMonthly || 0, 30 * 24 * HOUR);
      const gain = boost(rnd(3000, 6000)); u.cash += gain; u.lastMonthly = Date.now(); save();
      await card(ctx, 'Mensual', [['Recibiste', coins(gain)], ['Cartera', coins(u.cash)]]);
    },
  },
  {
    name: 'robar2', aliases: ['asalto'], cat: 'economia', usage: '@usuario', desc: 'Asalto arriesgado (puedes perder más)',
    run: async (ctx) => {
      const t = ctx.target(); if (!t) throw usageErr('Menciona a quien asaltarás.');
      const u = bank(user(ctx.uid, ctx.pushName)); cooldown(u.lastAsalto || 0, HOUR);
      const v = user(t.split('@')[0]); if (v.cash < 200) throw new CmdError('Esa persona casi no tiene coins en la cartera.', 'ASALTO');
      u.lastAsalto = Date.now();
      const ok = Math.random() < 0.35; const monto = Math.min(v.cash, rnd(100, Math.floor(v.cash * 0.4)));
      if (ok) { v.cash -= monto; u.cash += monto; } else { const multa = Math.min(u.cash, rnd(200, 800)); u.cash -= multa; v.cash += multa; }
      save();
      await card(ctx, 'Asalto', [['Resultado', ok ? `robaste ${coins(monto)}` : 'te atraparon'], ['Cartera', coins(u.cash)]]);
    },
  },
];
