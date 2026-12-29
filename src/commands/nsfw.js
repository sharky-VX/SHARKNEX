import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { cfg } from '../config.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { ytdlp, rm } from '../lib/media.js';
import { clip, bold } from '../lib/fmt.js';
import { bannerBuffer } from '../lib/banner.js';
import { num } from '../lib/msg.js';

const isUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim());

// Resultados pendientes: key = chat:sender → { results, site, at }
const pending = new Map();
const TTL = 10 * 60 * 1000; // 10 min

function pendingKey(ctx) {
  return `${ctx.chat}:${num(ctx.sender)}`;
}

function cleanPending() {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > TTL) pending.delete(k);
}

function runYtdlp(args, timeout = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cfg.ytdlp || 'yt-dlp', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('tiempo agotado')); }, timeout);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => {
      clearTimeout(t);
      reject(e.code === 'ENOENT' ? Object.assign(new Error('yt-dlp no está instalado'), { missing: true }) : e);
    });
    p.on('close', (c) => {
      clearTimeout(t);
      if (c === 0) resolve(out);
      else reject(new Error((err || out).trim().split('\n').slice(-3).join(' ') || `yt-dlp salió con ${c}`));
    });
  });
}

/** Busca hasta 10 resultados con yt-dlp (flat playlist) */
async function searchSite(site, query) {
  const q = String(query || '').trim();
  if (!q) throw usageErr('Escribe qué quieres buscar.');

  // Prefijos de búsqueda de yt-dlp
  const prefix = {
    ph: `phsearch10:${q}`,
    xnxx: `xnxxsearch10:${q}`,
    hentaila: null, // sin extractor de búsqueda fiable
  }[site];

  if (!prefix) {
    throw new CmdError(
      'HentaiLA no tiene búsqueda por texto con yt-dlp.\nPega un enlace directo del video.',
      'NSFW',
    );
  }

  const args = [
    '--flat-playlist', '--no-warnings', '--no-progress', '-q',
    '--socket-timeout', '20',
    '--print', '%(title)s@@@%(webpage_url)s@@@%(duration_string)s@@@%(uploader)s',
    '--playlist-end', '10',
  ];
  if (cfg.ytdlpCookies) args.push('--cookies', cfg.ytdlpCookies);
  if (cfg.ytdlpProxy) args.push('--proxy', cfg.ytdlpProxy);
  args.push(prefix);

  let stdout = '';
  try {
    stdout = await runYtdlp(args, 45000);
  } catch (e) {
    if (e.missing) throw new CmdError('Falta yt-dlp en el servidor.', 'NSFW');
    // Fallback: algunos yt-dlp usan otro nombre
    if (site === 'xnxx') {
      try {
        const args2 = [...args.slice(0, -1), `https://www.xnxx.com/search/${encodeURIComponent(q)}`];
        stdout = await runYtdlp(args2, 45000);
      } catch (e2) {
        throw new CmdError(`No pude buscar: ${String(e2.message || e.message).slice(0, 120)}`, 'NSFW');
      }
    } else {
      throw new CmdError(`No pude buscar: ${String(e.message).slice(0, 120)}`, 'NSFW');
    }
  }

  const results = [];
  for (const line of stdout.split('\n')) {
    const parts = line.split('@@@');
    if (parts.length < 2) continue;
    const [title, url, duration, uploader] = parts;
    if (!url || !/^https?:\/\//i.test(url)) continue;
    results.push({
      title: (title || 'Sin título').trim(),
      url: url.trim(),
      duration: (duration && duration !== 'NA' ? duration : '—').trim(),
      uploader: (uploader && uploader !== 'NA' ? uploader : '').trim(),
    });
    if (results.length >= 10) break;
  }

  if (!results.length) throw new CmdError('No encontré resultados con esa búsqueda.', 'NSFW');
  return results;
}

async function downloadUrl(ctx, name, url) {
  const { file, meta } = await ytdlp(url, 'video');
  try {
    if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) {
      throw new CmdError('El video pesa demasiado para WhatsApp.', 'NSFW');
    }
    const rows = [['Fuente', name]];
    if (meta.title) rows.push(['Título', clip(meta.title, 70)]);
    if (meta.uploader) rows.push(['Autor', meta.uploader]);
    if (meta.duration) rows.push(['Duración', meta.duration]);
    rows.push(['Enlace', url]);
    await ctx.card({ title: `🔞 ${name}`, rows, video: { url: file }, forward: true });
  } finally {
    rm(file);
  }
}

const SITE = {
  ph: { name: 'Pornhub', hosts: /pornhub\.com|phncdn\.com/i },
  xnxx: { name: 'XNXX', hosts: /xnxx\.com/i },
  hentaila: { name: 'HentaiLA', hosts: /hentaila\.com|hentaila\./i },
};

async function nsfwCmd(ctx, siteKey) {
  const site = SITE[siteKey];
  const raw = (ctx.text || ctx.quoted?.text || '').trim();
  if (!raw) {
    throw usageErr(
      `Uso:\n` +
      `• .${ctx.cmd} <enlace>  → descarga directo\n` +
      `• .${ctx.cmd} <búsqueda> → 10 resultados, luego .nspick 1-10`,
    );
  }

  // Enlace directo
  if (isUrl(raw)) {
    const u = raw.match(/https?:\/\/\S+/i)[0];
    if (!site.hosts.test(u) && siteKey !== 'hentaila') {
      // permitir genérico si parece del sitio; si no, igual intentamos
    }
    return downloadUrl(ctx, site.name, u);
  }

  // Búsqueda
  await ctx.send({ text: `🔍 Buscando en *${site.name}*...\n> ✎ _${clip(raw, 60)}_` }, { quoted: ctx.m }).catch(() => {});

  const results = await searchSite(siteKey, raw);
  cleanPending();
  pending.set(pendingKey(ctx), { results, site: siteKey, at: Date.now() });

  let text = `🔞 *${site.name}* · ${results.length} resultados\n\n`;
  results.forEach((r, i) => {
    text += `*${i + 1}.* ${clip(r.title, 55)}\n`;
    text += `   ⏱ ${r.duration}${r.uploader ? ` · ${clip(r.uploader, 25)}` : ''}\n`;
  });
  text += `\n> ✎ Elige con *.nspick 1-${results.length}*\n> ✎ Los resultados caducan en 10 min.`;

  await ctx.send({ text }, { quoted: ctx.m });
}

async function nspick(ctx) {
  cleanPending();
  const key = pendingKey(ctx);
  const data = pending.get(key);
  if (!data || !data.results?.length) {
    throw new CmdError(
      'No tienes una búsqueda pendiente.\nUsa primero *.ph*, *.xnxx* o *.hentaila* con una búsqueda.',
      'NSFW',
    );
  }

  const n = Number(ctx.args[0]);
  if (!Number.isInteger(n) || n < 1 || n > data.results.length) {
    throw usageErr(`Elige un número del 1 al ${data.results.length}.\nEjemplo: .nspick 3`);
  }

  const item = data.results[n - 1];
  const site = SITE[data.site];
  pending.delete(key);

  await ctx.send({
    text: `⬇️ Descargando *#${n}*\n> ✎ ${clip(item.title, 70)}`,
  }, { quoted: ctx.m }).catch(() => {});

  await downloadUrl(ctx, site.name, item.url);
}

async function menu2(ctx) {
  const rec = ctx.rt.rec;
  const img = bannerBuffer(rec);
  const list = [
    { name: 'ph', usage: '<búsqueda | enlace>', desc: 'Pornhub: busca o descarga' },
    { name: 'xnxx', usage: '<búsqueda | enlace>', desc: 'XNXX: busca o descarga' },
    { name: 'hentaila', usage: '<enlace>', desc: 'HentaiLA: descarga por enlace' },
    { name: 'nspick', usage: '<1-10>', desc: 'Elige un resultado de la búsqueda' },
    { name: 'menu2', usage: '', desc: 'Menú NSFW (oculto)' },
  ];
  let body = `   ❀ 𓆩 ${bold('NSFW')} 𓆪 ❀\n│\n`;
  for (const c of list) {
    body += `│ ✦ *${c.name}*${c.usage ? ` ${c.usage}` : ''}\n│    ˚ʚ ${bold(c.desc)} ɞ˚\n│\n`;
  }
  body += `\n> ✎ Esta categoría está oculta del menú principal.\n> ✎ Busca → te salen 10 → *.nspick N* descarga el video.`;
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
    name: 'nspick',
    aliases: ['nsp', 'picknsfw'],
    cat: 'nsfw',
    usage: '<1-10>',
    desc: 'Elige un video de la última búsqueda NSFW',
    run: nspick,
  },
  {
    name: 'xnxx',
    aliases: ['xn'],
    cat: 'nsfw',
    usage: '<búsqueda | enlace>',
    desc: 'Busca o descarga videos de XNXX',
    run: (ctx) => nsfwCmd(ctx, 'xnxx'),
  },
  {
    name: 'ph',
    aliases: ['pornhub', 'pornohub'],
    cat: 'nsfw',
    usage: '<búsqueda | enlace>',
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
