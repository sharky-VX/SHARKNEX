import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { cfg } from '../config.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { ytdlp, rm } from '../lib/media.js';
import { clip, bold } from '../lib/fmt.js';
import { bannerBuffer } from '../lib/banner.js';
import { num } from '../lib/msg.js';

const isUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim());

// Resultados pendientes por chat+usuario (caducan en 10 min)
const pending = new Map();
const TTL = 10 * 60 * 1000;

function pendingKey(ctx) {
  return `${ctx.chat}:${num(ctx.sender)}`;
}

function cleanPending() {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > TTL) pending.delete(k);
}

function runYtdlp(args, timeout = 50000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cfg.ytdlp || 'yt-dlp', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('tiempo agotado')); }, timeout);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => {
      clearTimeout(t);
      reject(e.code === 'ENOENT' ? Object.assign(new Error('yt-dlp no esta instalado'), { missing: true }) : e);
    });
    p.on('close', (c) => {
      clearTimeout(t);
      if (c === 0) resolve(out);
      else reject(new Error((err || out).trim().split('\n').slice(-3).join(' ') || `yt-dlp salio con ${c}`));
    });
  });
}

const SITE = {
  ph: {
    name: 'Pornhub',
    hosts: /pornhub\.com|phncdn\.com/i,
    searchUrl: (q) => `https://www.pornhub.com/video/search?search=${encodeURIComponent(q)}`,
  },
  xnxx: {
    name: 'XNXX',
    hosts: /xnxx\.com/i,
    searchUrl: (q) => `https://www.xnxx.com/search/${encodeURIComponent(q)}`,
  },
  hentaila: {
    name: 'HentaiLA',
    hosts: /hentaila\.com|hentaila\./i,
    searchUrl: null,
  },
};

/** Busca hasta 10 resultados usando la URL de busqueda del sitio + yt-dlp flat */
async function searchSite(siteKey, query) {
  const site = SITE[siteKey];
  const q = String(query || '').trim();
  if (!q) throw usageErr('Escribe que quieres buscar.');
  if (!site.searchUrl) {
    throw new CmdError(
      `*${site.name}* solo acepta enlace directo.\n` +
      `> Ejemplo: .${siteKey} https://...`,
      'NSFW',
    );
  }

  const url = site.searchUrl(q);
  const args = [
    '--flat-playlist', '--no-warnings', '--no-progress', '-q',
    '--socket-timeout', '20',
    '--print', '%(title)s@@@%(webpage_url)s@@@%(duration_string)s@@@%(uploader)s',
    '--playlist-end', '10',
  ];
  if (cfg.ytdlpCookies) args.push('--cookies', cfg.ytdlpCookies);
  if (cfg.ytdlpProxy) args.push('--proxy', cfg.ytdlpProxy);
  args.push(url);

  let stdout = '';
  try {
    stdout = await runYtdlp(args, 50000);
  } catch (e) {
    if (e.missing) throw new CmdError('Falta yt-dlp en el servidor.', 'NSFW');
    throw new CmdError(`No pude buscar en ${site.name}.\n> ${String(e.message).slice(0, 100)}`, 'NSFW');
  }

  const results = [];
  const seen = new Set();
  for (const line of stdout.split('\n')) {
    const parts = line.split('@@@');
    if (parts.length < 2) continue;
    const [title, link, duration, uploader] = parts;
    if (!link || !/^https?:\/\//i.test(link)) continue;
    if (seen.has(link)) continue;
    seen.add(link);
    results.push({
      title: (title || 'Sin titulo').trim(),
      url: link.trim(),
      duration: (duration && duration !== 'NA' ? duration : '-').trim(),
      uploader: (uploader && uploader !== 'NA' ? uploader : '').trim(),
    });
    if (results.length >= 10) break;
  }

  if (!results.length) {
    throw new CmdError(`Sin resultados para *${clip(q, 40)}* en ${site.name}.`, 'NSFW');
  }
  return results;
}

async function downloadUrl(ctx, name, url) {
  const { file, meta } = await ytdlp(url, 'video');
  try {
    if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) {
      throw new CmdError('El video pesa demasiado para WhatsApp.', 'NSFW');
    }
    const rows = [['Fuente', name]];
    if (meta.title) rows.push(['Titulo', clip(meta.title, 70)]);
    if (meta.uploader) rows.push(['Autor', meta.uploader]);
    if (meta.duration) rows.push(['Duracion', meta.duration]);
    rows.push(['Enlace', url]);
    await ctx.card({ title: name, rows, video: { url: file }, forward: true });
  } finally {
    rm(file);
  }
}

async function nsfwCmd(ctx, siteKey) {
  const site = SITE[siteKey];
  const raw = (ctx.text || ctx.quoted?.text || '').trim();

  if (!raw) {
    throw usageErr(
      `*${site.name}*\n` +
      `> .${ctx.cmd} <busqueda>  → lista de 10, luego .nspick N\n` +
      `> .${ctx.cmd} <enlace>    → descarga directa`,
    );
  }

  // Enlace directo
  if (isUrl(raw)) {
    const u = raw.match(/https?:\/\/\S+/i)[0];
    return downloadUrl(ctx, site.name, u);
  }

  // Solo HentaiLA no tiene busqueda
  if (!site.searchUrl) {
    throw new CmdError(
      `*${site.name}* solo acepta enlace directo.\n` +
      `> Ejemplo: .hentaila https://hentaila.com/...`,
      'NSFW',
    );
  }

  const results = await searchSite(siteKey, raw);
  cleanPending();
  pending.set(pendingKey(ctx), { results, site: siteKey, at: Date.now() });

  let text = `✦ *${site.name}* · ${results.length} resultados\n`;
  results.forEach((r, i) => {
    text += `\n*${i + 1}.* ${clip(r.title, 52)}`;
    text += `\n> ${r.duration}${r.uploader ? ` · ${clip(r.uploader, 22)}` : ''}`;
  });
  text += `\n\n> ✎ Elige con *.nspick 1-${results.length}*`;
  text += `\n> ✎ Caduca en 10 min`;

  await ctx.send({ text }, { quoted: ctx.m });
}

async function nspick(ctx) {
  cleanPending();
  const key = pendingKey(ctx);
  const data = pending.get(key);

  if (!data || !data.results?.length) {
    throw new CmdError(
      'No tienes busqueda pendiente.\n' +
      '> Usa primero *.ph* o *.xnxx* con una busqueda.',
      'NSFW',
    );
  }

  const n = Number(ctx.args[0]);
  if (!Number.isInteger(n) || n < 1 || n > data.results.length) {
    throw usageErr(`Elige un numero del 1 al ${data.results.length}.\n> Ejemplo: .nspick 3`);
  }

  const item = data.results[n - 1];
  const site = SITE[data.site];
  pending.delete(key);

  await downloadUrl(ctx, site.name, item.url);
}

async function menu2(ctx) {
  const rec = ctx.rt.rec;
  const img = bannerBuffer(rec);
  const body =
    `   ❀ 𓆩 ${bold('NSFW')} 𓆪 ❀\n│\n` +
    `│ ✦ *ph* <busqueda | enlace>\n│    ˚ʚ Pornhub: busca o descarga ɞ˚\n│\n` +
    `│ ✦ *xnxx* <busqueda | enlace>\n│    ˚ʚ XNXX: busca o descarga ɞ˚\n│\n` +
    `│ ✦ *hentaila* <enlace>\n│    ˚ʚ HentaiLA: solo por enlace ɞ˚\n│\n` +
    `│ ✦ *nspick* <1-10>\n│    ˚ʚ Elige un resultado de la busqueda ɞ˚\n│\n` +
    `│ ✦ *menu2*\n│    ˚ʚ Este menu (oculto) ɞ˚\n\n` +
    `> ✎ Oculto del menu principal\n` +
    `> ✎ Busca → lista de 10 → *.nspick N*`;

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
    desc: 'Menu NSFW (oculto del menu principal)',
    run: menu2,
  },
  {
    name: 'nspick',
    aliases: ['nsp', 'picknsfw'],
    cat: 'nsfw',
    usage: '<1-10>',
    desc: 'Elige un video de la ultima busqueda NSFW',
    run: nspick,
  },
  {
    name: 'xnxx',
    aliases: ['xn'],
    cat: 'nsfw',
    usage: '<busqueda | enlace>',
    desc: 'Busca o descarga videos de XNXX',
    run: (ctx) => nsfwCmd(ctx, 'xnxx'),
  },
  {
    name: 'ph',
    aliases: ['pornhub', 'pornohub'],
    cat: 'nsfw',
    usage: '<busqueda | enlace>',
    desc: 'Busca o descarga videos de Pornhub',
    run: (ctx) => nsfwCmd(ctx, 'ph'),
  },
  {
    name: 'hentaila',
    aliases: ['hentai', 'hla'],
    cat: 'nsfw',
    usage: '<enlace>',
    desc: 'Descarga video de HentaiLA (solo enlace)',
    run: (ctx) => nsfwCmd(ctx, 'hentaila'),
  },
];
