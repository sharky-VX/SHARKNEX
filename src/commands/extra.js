import { db } from '../lib/db.js';
import { user } from '../lib/eco.js';
import { cfg } from '../config.js';
import { num } from '../lib/msg.js';
import { ffmpeg, tmpFile, rm } from '../lib/media.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { clip, coins } from '../lib/fmt.js';
import fs from 'node:fs';

export default [
  {
    name: 'gp', aliases: ['infogrupo', 'groupinfo'], cat: 'grupos', usage: '', desc: 'Panel del grupo: admins, miembros y ajustes', group: true,
    run: async (ctx) => {
      const g = await ctx.group();
      const owner = g.owner || g.participants.find((p) => p.admin === 'superadmin')?.id || '';
      const admins = g.participants.filter((p) => p.admin).length;
      const st = db.chats.data.groups[ctx.chat] || {};
      const on = (v) => (v ? '✓ Activado' : '✘ Desactivado');
      const prim = st.primary ? (db.bots.data.list[st.primary]?.name || '—') : 'ninguno';
      await ctx.card({
        title: 'Panel del grupo', mentions: owner ? [owner] : [],
        rows: [['Nombre', g.subject], ['Creador', owner ? `@${num(owner)}` : '—'], ['Miembros', g.participants.length], ['Admins', admins],
          ['Chat', g.announce ? 'solo admins' : 'abierto'], ['Bot primario', prim], ['Solo admins', on(st.onlyAdmin)],
          ['Economía', st.economy === false ? '✘ Desactivada' : '✓ Activada'], ['Gacha', st.gacha === false ? '✘ Desactivado' : '✓ Activado'],
          ['Bot', st.botOff ? '✘ Desactivado' : '✓ Activado'], ['Antilink', on(st.antilink)], ['Bienvenida', on(st.welcome)], ['Despedida', on(st.bye)],
          ['Alertas', `${Object.values(st.warns || {}).reduce((a, w) => a + (w.n || 0), 0)} advertencias · ${Object.values(st.muted || {}).filter((e) => !e || e > Date.now()).length} silenciados`]],
      });
    },
  },
  {
    name: 'pp', aliases: ['foto', 'fotoperfil'], cat: 'info', usage: '[@usuario]', desc: 'Foto de perfil de un usuario',
    run: async (ctx) => {
      const t = ctx.target() || ctx.sender;
      let url;
      try { url = await ctx.sock.profilePictureUrl(t, 'image'); } catch { throw new CmdError('Esa cuenta no tiene foto de perfil visible.', 'FOTO'); }
      await ctx.card({ title: 'Foto de perfil', rows: [['Usuario', `@${num(t)}`]], image: { url }, mentions: [t] });
    },
  },
  {
    name: 'shazam', aliases: ['whatmusic', 'quecancion'], cat: 'descargas', usage: '(responde a un audio/video) o <enlace>', desc: 'Reconoce una canción y manda su ficha y la canción completa',
    run: async (ctx) => {
      const link = (ctx.text || '').match(/https?:\/\/\S+/)?.[0];
      const media = link ? null : ctx.media(['audio', 'video', 'document']);
      if (!link && !media) throw usageErr('Responde a un audio o video, o pega un enlace: .shazam <enlace>');
      let buf;
      if (link) {
        const { ytdlp, rm: rmf } = await import('../lib/media.js');
        const got = await ytdlp(link, 'audio');
        buf = fs.readFileSync(got.file); rmf(got.file);
      } else buf = await media.download();
      const { recognize } = await import('../lib/shazam.js');
      const hit = await recognize(buf);
      if (!hit) throw new CmdError('No reconocí la canción. Prueba con un audio más claro (5–15 s) sin mucho ruido.', 'SHAZAM');
      const { fullTrack } = await import('../lib/ellenmedia.js');
      const rows = [['Título', hit.title], ['Artista', hit.artist || '—'], ['Álbum', hit.album || '—'], ['Año', hit.year || '—'], ['Enlace', hit.link || '—']];
      const card = hit.cover ? ctx.send({ image: { url: hit.cover }, caption: card2('Shazam', rows) }, { quoted: ctx.m }) : ctx.card({ title: 'Shazam', rows, foot: false });
      await Promise.all([card, fullTrack(ctx, hit).catch(() => {})]);
    },
  },
];

// Comandos de diversión y utilidad
const card2 = (title, rows) => `✦ ${title}\n${rows.map(([k, v]) => `> ✎ ${k}: *${v}*`).join('\n')}`;

export const fun = [
  { name: 'dado', aliases: ['dice'], cat: 'utils', usage: '[caras]', desc: 'Tira un dado', run: async (ctx) => {
    const n = Math.min(100, Math.max(2, Number(ctx.args[0]) || 6));
    await ctx.card({ title: 'Dado', rows: [['Caras', n], ['Resultado', 1 + Math.floor(Math.random() * n)]] });
  } },
  { name: 'ship', aliases: ['love', 'compatibilidad'], cat: 'utils', usage: '<nombre1> <nombre2>', desc: 'Porcentaje de compatibilidad', run: async (ctx) => {
    const [a, b] = ctx.args;
    if (!a || !b) throw usageErr('Escribe dos nombres.');
    const pct = [...`${a}${b}`.toLowerCase()].reduce((x, ch) => x + ch.charCodeAt(0), 0) % 101;
    await ctx.card({ title: 'Compatibilidad', rows: [['Pareja', `${a} y ${b}`], ['Porcentaje', `${pct}%`]] });
  } },
  { name: '8ball', aliases: ['bola', 'pregunta'], cat: 'utils', usage: '<pregunta>', desc: 'Responde una pregunta de sí o no', run: async (ctx) => {
    if (!ctx.text) throw usageErr('Haz una pregunta.');
    const R = ['Sí', 'No', 'Probablemente sí', 'Probablemente no', 'Ni idea', 'Sin duda', 'Mejor no preguntes', 'Cuenta con ello'];
    await ctx.card({ title: '8 bola', rows: [['Pregunta', ctx.text], ['Respuesta', R[Math.floor(Math.random() * R.length)]]] });
  } },
  { name: 'id', aliases: ['jid'], cat: 'info', usage: '', desc: 'Muestra el ID de este chat y el tuyo', run: async (ctx) => {
    await ctx.card({ title: 'ID', rows: [['Chat', ctx.chat], ['Tú', num(ctx.sender)]] });
  } },
];

// Panel del owner: comandos más usados y los que nadie usa
export const panel = [
  { name: 'sharknex', cat: 'info', owner: true, usage: '', desc: 'Panel del owner: más usados y sin uso', run: async (ctx) => {
    const { registry } = await import('./index.js');
    const counts = db.stats.data.cmd;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const unused = registry.commands.map((c) => c.name).filter((n) => !counts[n]);
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    await ctx.card({
      title: 'Panel SHARKNEX', rows: [['Usos totales', total], ['Sin uso', unused.length]],
      body: `❀ *Más usados*\n${top.length ? top.map(([n, c], i) => `> ✎ *${i + 1}.* ${n}: ${c}`).join('\n') : '> ✎ Todavía no hay usos.'}\n\n❀ *Sin uso*\n${unused.length ? unused.map((n) => `> ✎ ${n}`).join('\n') : '> ✎ Todos se han usado.'}`,
    });
  } },
];
