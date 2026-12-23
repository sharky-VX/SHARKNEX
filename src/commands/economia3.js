import { user, save } from '../lib/eco.js';
import { coins } from '../lib/fmt.js';
import { usageErr, CmdError } from '../lib/errors.js';

const rnd = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SYM = ['🍒', '🍋', '🔔', '💎', '7️⃣', '⭐'];

// Mensaje que se edita para dar sensación de movimiento
async function animate(ctx, frames, delay = 550) {
  const sent = await ctx.send({ text: frames[0] }, { quoted: ctx.m });
  for (const f of frames.slice(1)) {
    await sleep(delay);
    await ctx.sock.sendMessage(ctx.chat, { text: f, edit: sent.key }).catch(() => {});
  }
  return sent;
}

const stake = (ctx, n) => {
  const u = user(ctx.uid, ctx.pushName);
  if (!Number.isInteger(n) || n < 10) throw usageErr('Apuesta al menos 10 coins.');
  if (u.cash < n) throw new CmdError('No tienes esa cantidad en la cartera.', 'APUESTA');
  return u;
};

export default [
  {
    name: 'casino', aliases: ['slots', 'tragamonedas2'], cat: 'economia', usage: '<cantidad>', desc: 'Tragamonedas animado (3 iguales = premio grande)',
    run: async (ctx) => {
      const n = Number(ctx.args[0]); const u = stake(ctx, n);
      const reels = [rnd(0, 5), rnd(0, 5), rnd(0, 5)];
      const frame = (a, b, c) => `✦ *CASINO* · apuesta ${coins(n)}\n\n┃ ${a} ┃ ${b} ┃ ${c} ┃\n\n> ✎ ${a === b && b === c ? '¡Premio!' : 'girando...'}`;
      const spin = () => [rnd(0, 5), rnd(0, 5), rnd(0, 5)];
      const f = [spin(), spin(), spin()];
      const frames = [
        frame(SYM[rnd(0, 5)], SYM[rnd(0, 5)], SYM[rnd(0, 5)]),
        frame(SYM[rnd(0, 5)], SYM[rnd(0, 5)], SYM[reels[2]]),
        frame(SYM[rnd(0, 5)], SYM[reels[1]], SYM[reels[2]]),
        frame(SYM[reels[0]], SYM[reels[1]], SYM[reels[2]]),
      ];
      const [a, b, c] = reels.map((i) => SYM[i]);
      const mult = reels[0] === reels[1] && reels[1] === reels[2] ? (reels[0] === 4 ? 15 : 6) : (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) ? 1.8 : 0;
      const pay = Math.floor(n * mult);
      u.cash += pay - n; save();
      frames[3] = frame(a, b, c) + `\n\n> ✎ ${pay ? `ganas ${coins(pay)}` : `pierdes ${coins(n)}`}\n> ✎ Cartera: *${coins(u.cash)}*`;
      void f;
      await animate(ctx, frames, 600);
    },
  },
  {
    name: 'rascar', aliases: ['scratch', 'rasca'], cat: 'economia', usage: '<cantidad>', desc: 'Boleto de rascar: se descubre poco a poco',
    run: async (ctx) => {
      const n = Number(ctx.args[0]); const u = stake(ctx, n);
      const win = Math.random() < 0.42; const prize = win ? Math.round(n * (1.5 + Math.random() * 6)) : 0;
      const cells = [0, 1, 2].map(() => (win ? '💰' : '❌'));
      const hidden = ['❔', '❔', '❔'];
      const show = (k) => hidden.map((h, i) => (i < k ? cells[i] : h)).join('  ');
      u.cash += prize - n; save();
      const frames = [
        `✦ *RASCAR* · boleto ${coins(n)}\n\n${show(0)}\n\n> ✎ Rascando...`,
        `✦ *RASCAR* · boleto ${coins(n)}\n\n${show(1)}\n\n> ✎ Rascando...`,
        `✦ *RASCAR* · boleto ${coins(n)}\n\n${show(2)}\n\n> ✎ ${win ? `¡Premio de ${coins(prize)}!` : 'Nada esta vez.'}\n> ✎ Cartera: *${coins(u.cash)}*`,
      ];
      await animate(ctx, frames, 700);
    },
  },
  {
    name: 'carrera', aliases: ['horse', 'caballos'], cat: 'economia', usage: '<1-4> <cantidad>', desc: 'Carrera de 4 caballos: apuesta a uno',
    run: async (ctx) => {
      const pick = Number(ctx.args[0]); const n = Number(ctx.args[1]); const u = stake(ctx, n);
      if (!Number.isInteger(pick) || pick < 1 || pick > 4) throw usageErr('Elige un caballo del 1 al 4. Ej: .carrera 2 100');
      const pos = [0, 0, 0, 0]; const meta = 12;
      const track = () => pos.map((p, i) => `🐎${i + 1} ${'·'.repeat(p)}🏁`.replace(/^/, '')).join('\n');
      const frames = [];
      while (Math.max(...pos) < meta) {
        for (let i = 0; i < 4; i++) pos[i] = Math.min(meta, pos[i] + rnd(0, 3));
        frames.push(`✦ *CARRERA* · apostaste al ${pick} (${coins(n)})\n\n${track()}`);
        if (frames.length > 6) break;
      }
      const winner = pos.indexOf(Math.max(...pos)) + 1;
      const win = winner === pick; const prize = win ? n * 3 : 0;
      u.cash += win ? prize - n : -n; save();
      frames.push(`✦ *CARRERA* · ganó el ${winner}\n\n${track()}\n\n> ✎ ${win ? `¡Ganaste ${coins(prize)}!` : `Perdiste ${coins(n)}.`}\n> ✎ Cartera: *${coins(u.cash)}*`);
      await animate(ctx, frames, 700);
    },
  },
];
