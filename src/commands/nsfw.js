import fs from 'node:fs';
import { cfg } from '../config.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { ytdlp, rm } from '../lib/media.js';
import { clip, bold } from '../lib/fmt.js';
import { bannerBuffer } from '../lib/banner.js';
import { num } from '../lib/msg.js';
import { getText } from '../lib/http.js';

const isUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim());

const pending = new Map();
const TTL = 10 * 60 * 1000;

function pendingKey(ctx) {
  return `${ctx.chat}:${num(ctx.sender)}`;
}

function cleanPending() {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > TTL) pending.delete(k);
}

const UA = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9,es;q=0.8',
};

const SITE = {
  ph: {
    name: 'Pornhub',
    hosts: /pornhub\.com|phncdn\.com/i,
    cmd: 'ph',
  },
  xnxx: {
    name: 'XNXX',
    hosts: /xnxx\.com/i,
    cmd: 'xnxx',
  },
  hentaila: {
    name: 'HentaiLA',
    hosts: /hentaila\.com|hentaila\./i,
    cmd: 'hentaila',
  },
};

function decode(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\u0026/g, '&')
    .replace(/\\"/g, '"')
    .trim();
}

/** Scrape Pornhub search results from HTML */
async function searchPornhub(q) {
  const url = `https://www.pornhub.com/video/search?search=${encodeURIComponent(q)}`;
  let html = '';
  try {
    html = await getText(url, { timeout: 18000, headers: { ...UA, referer: 'https://www.pornhub.com/' } });
  } catch (e) {
    // fallback mirror-like path
    try {
      html = await getText(`https://www.pornhub.com/video/search?search=${encodeURIComponent(q)}&page=1`, {
        timeout: 18000,
        headers: { ...UA, referer: 'https://www.pornhub.com/' },
      });
    } catch (e2) {
      throw new CmdError(
        `No pude buscar en Pornhub (HTTP ${e.status || e2.status || 'error'}).\n` +
        `> Prueba con un enlace directo: .ph https://www.pornhub.com/view_video.php?viewkey=...`,
        'NSFW',
      );
    }
  }

  const results = [];
  const seen = new Set();

  // viewkey links + titles from common PH markup
  const re = /href="(\/view_video\.php\?viewkey=[a-zA-Z0-9]+)"[^>]*?(?:title|data-title)="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html)) && results.length < 10) {
    const link = `https://www.pornhub.com${m[1]}`;
    if (seen.has(link)) continue;
    seen.add(link);
    results.push({ title: decode(m[2]), url: link, duration: '-', uploader: '' });
  }

  // alternate pattern: data-video-id / title nearby
  if (results.length < 5) {
    const re2 = /viewkey=([a-zA-Z0-9]+)[^>]{0,200}?title="([^"]{3,120})"/gi;
    while ((m = re2.exec(html)) && results.length < 10) {
      const link = `https://www.pornhub.com/view_video.php?viewkey=${m[1]}`;
      if (seen.has(link)) continue;
      seen.add(link);
      results.push({ title: decode(m[2]), url: link, duration: '-', uploader: '' });
    }
  }

  // duration if present near viewkey
  const durRe = /viewkey=([a-zA-Z0-9]+)[\s\S]{0,400}?class="duration"[^>]*>([^<]+)</gi;
  const durs = new Map();
  while ((m = durRe.exec(html))) durs.set(m[1], decode(m[2]).trim());
  for (const r of results) {
    const key = r.url.match(/viewkey=([a-zA-Z0-9]+)/)?.[1];
    if (key && durs.has(key)) r.duration = durs.get(key);
  }

  if (!results.length) {
    throw new CmdError(`Sin resultados en Pornhub para *${clip(q, 40)}*.`, 'NSFW');
  }
  return results;
}

/** Scrape XNXX search results from HTML */
async function searchXnxx(q) {
  const url = `https://www.xnxx.com/search/${encodeURIComponent(q)}`;
  let html = '';
  try {
    html = await getText(url, { timeout: 18000, headers: { ...UA, referer: 'https://www.xnxx.com/' } });
  } catch (e) {
    throw new CmdError(
      `No pude buscar en XNXX (HTTP ${e.status || 'error'}).\n` +
      `> Prueba con un enlace directo: .xnxx https://www.xnxx.com/video-...`,
      'NSFW',
    );
  }

  const results = [];
  const seen = new Set();

  // /video-xxxxx/slug
  const re = /href="(\/video-[a-z0-9]+\/[^"]+)"[^>]*?(?:title="([^"]+)")?/gi;
  let m;
  while ((m = re.exec(html)) && results.length < 10) {
    const path = m[1].split('?')[0];
    if (!/\/video-[a-z0-9]+\//i.test(path)) continue;
    const link = `https://www.xnxx.com${path}`;
    if (seen.has(link)) continue;
    seen.add(link);
    const title = decode(m[2] || path.split('/').pop().replace(/-/g, ' '));
    results.push({ title, url: link, duration: '-', uploader: '' });
  }

  // metadata block style
  if (results.length < 5) {
    const re2 = /data-video-id="[^"]*"[\s\S]{0,300}?href="(\/video-[a-z0-9]+\/[^"]+)"[\s\S]{0,200}?>([^<]{3,100})</gi;
    while ((m = re2.exec(html)) && results.length < 10) {
      const link = `https://www.xnxx.com${m[1].split('?')[0]}`;
      if (seen.has(link)) continue;
      seen.add(link);
      results.push({ title: decode(m[2]), url: link, duration: '-', uploader: '' });
    }
  }

  // durations
  const durRe = /href="(\/video-[a-z0-9]+\/[^"]+)"[\s\S]{0,350}?class="duration"[^>]*>([^<]+)</gi;
  const durs = new Map();
  while ((m = durRe.exec(html))) durs.set(`https://www.xnxx.com${m[1].split('?')[0]}`, decode(m[2]).trim());
  for (const r of results) if (durs.has(r.url)) r.duration = durs.get(r.url);

  if (!results.length) {
    throw new CmdError(`Sin resultados en XNXX para *${clip(q, 40)}*.`, 'NSFW');
  }
  return results;
}

async function searchSite(siteKey, query) {
  const q = String(query || '').trim();
  if (!q) throw usageErr('Escribe que quieres buscar.');
  if (siteKey === 'ph') return searchPornhub(q);
  if (siteKey === 'xnxx') return searchXnxx(q);
  throw new CmdError(
    `*HentaiLA* solo acepta enlace directo.\n` +
    `> Ejemplo: .hentaila https://hentaila.com/...`,
    'NSFW',
  );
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
      `> .${site.cmd} <busqueda>  → lista de 10, luego .nspick N\n` +
      `> .${site.cmd} <enlace>    → descarga directa`,
    );
  }

  if (isUrl(raw)) {
    const u = raw.match(/https?:\/\/\S+/i)[0];
    return downloadUrl(ctx, site.name, u);
  }

  if (siteKey === 'hentaila') {
    throw new CmdError(
      `*HentaiLA* solo acepta enlace directo.\n` +
      `> Ejemplo: .hentaila https://hentaila.com/...`,
      'NSFW',
    );
  }

  const results = await searchSite(siteKey, raw);
  cleanPending();
  pending.set(pendingKey(ctx), { results, site: siteKey, at: Date.now() });

  let text = `✦ *${site.name}* · ${results.length} resultados\n`;
  results.forEach((r, i) => {
    text += `\n*${i + 1}.* ${clip(r.title, 55)}`;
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
