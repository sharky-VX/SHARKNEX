import fs from 'node:fs';
import { cfg } from '../config.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { ytdlp, rm } from '../lib/media.js';
import { clip, bold, card } from '../lib/fmt.js';
import { bannerBuffer } from '../lib/banner.js';

const isUrl = (s) => /^https?:\/\/\S+$/i.test(s || '');

async function downloadAdult(ctx, name, hosts) {
  const raw = ctx.text || ctx.quoted?.text || '';
  const u = raw.match(/https?:\/\/\S+/i)?.[0];
  if (!u || !isUrl(u) || !hosts.test(u)) {
    throw usageErr(`Pásame un enlace válido de ${name}.\nEjemplo: .${ctx.cmd} https://...`);
  }
  const { file, meta } = await ytdlp(u, 'video');
  try {
    if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) {
      throw new CmdError('El video pesa demasiado para WhatsApp.', 'NSFW');
    }
    const rows = [['Fuente', name]];
    if (meta.title) rows.push(['Título', clip(meta.title, 70)]);
    if (meta.uploader) rows.push(['Autor', meta.uploader]);
    if (meta.duration) rows.push(['Duración', meta.duration]);
    rows.push(['Enlace', u]);
    await ctx.card({ title: `🔞 ${name}`, rows, video: { url: file }, forward: true });
  } finally {
    rm(file);
  }
}

async function menu2(ctx) {
  const rec = ctx.rt.rec;
  const img = bannerBuffer(rec);
  const list = [
    { name: 'xnxx', usage: '<enlace>', desc: 'Descarga video de XNXX' },
    { name: 'ph', usage: '<enlace>', desc: 'Descarga video de Pornhub' },
    { name: 'hentaila', usage: '<enlace>', desc: 'Descarga video de HentaiLA' },
    { name: 'menu2', usage: '', desc: 'Menú NSFW (oculto)' },
  ];
  let body = `   ❀ 𓆩 ${bold('NSFW')} 𓆪 ❀\n│\n`;
  for (const c of list) {
    body += `│ ✦ *${c.name}*${c.usage ? ` ${c.usage}` : ''}\n│    ˚ʚ ${bold(c.desc)} ɞ˚\n│\n`;
  }
  body += `\n> ✎ Esta categoría está oculta del menú principal.\n> ✎ Usa *.menu2* para verla.`;
  try {
    await ctx.send({ image: img, caption: body }, { quoted: ctx.m, forward: true });
  } catch {
    await ctx.send({ text: body }, { quoted: ctx.m });
  }
}

export default [
  {
    name: 'menu2',
    aliases: ['menunsfw', 'nsfwmenu'],
    cat: 'nsfw',
    usage: '',
    desc: 'Menú NSFW (oculto del menú principal)',
    run: menu2,
  },
  {
    name: 'xnxx',
    aliases: ['xn'],
    cat: 'nsfw',
    usage: '<enlace>',
    desc: 'Descarga video de XNXX',
    run: (ctx) => downloadAdult(ctx, 'XNXX', /xnxx\.com/i),
  },
  {
    name: 'ph',
    aliases: ['pornhub', 'pornohub'],
    cat: 'nsfw',
    usage: '<enlace>',
    desc: 'Descarga video de Pornhub',
    run: (ctx) => downloadAdult(ctx, 'Pornhub', /pornhub\.com|ph\.com/i),
  },
  {
    name: 'hentaila',
    aliases: ['hentai', 'hla'],
    cat: 'nsfw',
    usage: '<enlace>',
    desc: 'Descarga video de HentaiLA',
    run: (ctx) => downloadAdult(ctx, 'HentaiLA', /hentaila\.com|hentaila\./i),
  },
];
