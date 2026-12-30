import fs from 'node:fs';
import { cfg } from '../config.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { ytdlp, rm, tmpFile } from '../lib/media.js';
import { clip, bold } from '../lib/fmt.js';
import { bannerBuffer } from '../lib/banner.js';
import { num } from '../lib/msg.js';
import { getText, getBuf } from '../lib/http.js';

const isUrl = (s) => /^https?:\/\/\S+$/i.test(String(s || '').trim());

const pending = new Map();
const TTL = 10 * 60 * 1000;

function pendingKeys(ctx) {
  const chat = ctx.chat;
  const ids = new Set([num(ctx.sender), ...(ctx.senderIds || []).map(num)].filter(Boolean));
  const keys = [`${chat}`];
  for (const id of ids) keys.push(`${chat}:${id}`);
  return keys;
}

function cleanPending() {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > TTL) pending.delete(k);
}

function savePending(ctx, data) {
  cleanPending();
  const payload = { ...data, at: Date.now() };
  for (const k of pendingKeys(ctx)) pending.set(k, payload);
}

function loadPending(ctx) {
  cleanPending();
  for (const k of pendingKeys(ctx)) {
    const v = pending.get(k);
    if (v?.results?.length) return v;
  }
  return null;
}

const UA = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9,es;q=0.8',
};

const SITE = {
  ph: { name: 'Pornhub', hosts: /pornhub\.com|phncdn\.com/i, cmd: 'ph' },
  xnxx: { name: 'XNXX', hosts: /xnxx\.com/i, cmd: 'xnxx' },
  hentaila: { name: 'HentaiLA', hosts: /hentaila\.com|hentaila\./i, cmd: 'hentaila' },
};

function decode(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\\u0026/g, '&').replace(/\\"/g, '"')
    .trim();
}

async function searchPornhub(q) {
  const url = `https://www.pornhub.com/video/search?search=${encodeURIComponent(q)}`;
  let html = '';
  try {
    html = await getText(url, { timeout: 18000, headers: { ...UA, referer: 'https://www.pornhub.com/' } });
  } catch (e) {
    try {
      html = await getText(`${url}&page=1`, { timeout: 18000, headers: { ...UA, referer: 'https://www.pornhub.com/' } });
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
  const re = /href="(\/view_video\.php\?viewkey=[a-zA-Z0-9]+)"[^>]*?(?:title|data-title)="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html)) && results.length < 10) {
    const link = `https://www.pornhub.com${m[1]}`;
    if (seen.has(link)) continue;
    seen.add(link);
    results.push({ title: decode(m[2]), url: link, duration: '-', uploader: '' });
  }
  if (results.length < 5) {
    const re2 = /viewkey=([a-zA-Z0-9]+)[^>]{0,200}?title="([^"]{3,120})"/gi;
    while ((m = re2.exec(html)) && results.length < 10) {
      const link = `https://www.pornhub.com/view_video.php?viewkey=${m[1]}`;
      if (seen.has(link)) continue;
      seen.add(link);
      results.push({ title: decode(m[2]), url: link, duration: '-', uploader: '' });
    }
  }
  const durRe = /viewkey=([a-zA-Z0-9]+)[\s\S]{0,400}?class="duration"[^>]*>([^<]+)</gi;
  const durs = new Map();
  while ((m = durRe.exec(html))) durs.set(m[1], decode(m[2]).trim());
  for (const r of results) {
    const key = r.url.match(/viewkey=([a-zA-Z0-9]+)/)?.[1];
    if (key && durs.has(key)) r.duration = durs.get(key);
  }
  if (!results.length) throw new CmdError(`Sin resultados en Pornhub para *${clip(q, 40)}*.`, 'NSFW');
  return results;
}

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
  let m;
  const re = /href="(\/video-[a-z0-9]+\/[^"]+)"[^>]*?(?:title="([^"]+)")?/gi;
  while ((m = re.exec(html)) && results.length < 10) {
    const path = m[1].split('?')[0];
    if (!/\/video-[a-z0-9]+\//i.test(path)) continue;
    const link = `https://www.xnxx.com${path}`;
    if (seen.has(link)) continue;
    seen.add(link);
    const title = decode(m[2] || path.split('/').pop().replace(/-/g, ' '));
    results.push({ title, url: link, duration: '-', uploader: '' });
  }
  if (results.length < 5) {
    const re2 = /data-video-id="[^"]*"[\s\S]{0,300}?href="(\/video-[a-z0-9]+\/[^"]+)"[\s\S]{0,200}?>([^<]{3,100})</gi;
    while ((m = re2.exec(html)) && results.length < 10) {
      const link = `https://www.xnxx.com${m[1].split('?')[0]}`;
      if (seen.has(link)) continue;
      seen.add(link);
      results.push({ title: decode(m[2]), url: link, duration: '-', uploader: '' });
    }
  }
  const durRe = /href="(\/video-[a-z0-9]+\/[^"]+)"[\s\S]{0,350}?class="duration"[^>]*>([^<]+)</gi;
  const durs = new Map();
  while ((m = durRe.exec(html))) durs.set(`https://www.xnxx.com${m[1].split('?')[0]}`, decode(m[2]).trim());
  for (const r of results) if (durs.has(r.url)) r.duration = durs.get(r.url);

  if (!results.length) throw new CmdError(`Sin resultados en XNXX para *${clip(q, 40)}*.`, 'NSFW');
  return results;
}

function skGet(arr, v, depth = 0, seen = null) {
  if (depth > 40) return null;
  const bag = seen || new Set();
  if (typeof v === 'number') {
    if (v < 0 || v >= arr.length) return null;
    if (bag.has(v)) return null;
    bag.add(v);
    return skGet(arr, arr[v], depth + 1, bag);
  }
  if (Array.isArray(v)) return v.map((x) => skGet(arr, x, depth + 1, new Set(bag)));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, val] of Object.entries(v)) o[k] = skGet(arr, val, depth + 1, new Set(bag));
    return o;
  }
  return v;
}

async function fetchHentailaData(path) {
  let dataUrl;
  if (path.includes('?')) {
    const [base, qs] = path.split('?');
    dataUrl = `https://hentaila.com${base}/__data.json?${qs}`;
  } else {
    dataUrl = `https://hentaila.com${path}/__data.json`;
  }
  const html = await getText(dataUrl, {
    timeout: 18000,
    headers: { ...UA, accept: 'application/json', referer: 'https://hentaila.com/' },
  });
  const j = JSON.parse(html);
  const arr = j?.nodes?.[2]?.data;
  if (!Array.isArray(arr) || !arr.length) throw new CmdError('No pude leer datos de HentaiLA.', 'NSFW');
  return skGet(arr, arr[0]);
}

async function searchHentaila(q) {
  let root;
  try {
    root = await fetchHentailaData(`/catalogo?search=${encodeURIComponent(q)}`);
  } catch (e) {
    throw new CmdError(
      `No pude buscar en HentaiLA (HTTP ${e.status || 'error'}).\n` +
      `> Prueba con un enlace: .hentaila https://hentaila.com/media/...`,
      'NSFW',
    );
  }
  const list = Array.isArray(root?.results) ? root.results : [];
  const results = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const title = item.title || item.slug;
    const slug = item.slug;
    if (!slug) continue;
    results.push({
      title: String(title),
      url: `https://hentaila.com/media/${slug}/1`,
      duration: '-',
      uploader: item.category?.name || '',
    });
    if (results.length >= 10) break;
  }
  if (!results.length) throw new CmdError(`Sin resultados en HentaiLA para *${clip(q, 40)}*.`, 'NSFW');
  return results;
}

async function resolveDirectMp4(pageUrl) {
  try {
    const html = await getText(pageUrl, {
      timeout: 18000,
      headers: {
        ...UA,
        referer: pageUrl,
      },
    });
    const found = [];
    // solo URLs que terminan en .mp4 (o .mp4?query)
    const re = /https?:\/\/[a-zA-Z0-9._:-]+(?:\/[\w.\-~%]+)*\/video\.mp4(?:\?[^\s"'<>]*)?/gi;
    let m;
    while ((m = re.exec(html))) {
      if (!found.includes(m[0])) found.push(m[0]);
    }
    const re2 = /https?:\/\/[a-zA-Z0-9._:-]+(?:\/[\w.\-~%]+)*\.mp4(?:\?[^\s"'<>]*)?/gi;
    while ((m = re2.exec(html))) {
      const u = m[0];
      if (/\.(?:js|css|gif|jpg|png|webp)(?:\?|$)/i.test(u)) continue;
      if (!found.includes(u)) found.push(u);
    }
    return found[0] || null;
  } catch {
    return null;
  }
}

function normalizeEmbedUrl(u) {
  let s = String(u || '').trim();
  if (!s) return null;
  // mp4upload embed -> id page
  let m = s.match(/mp4upload\.com\/embed-([a-z0-9]+)/i);
  if (m) return `https://www.mp4upload.com/${m[1]}`;
  // mega embed -> file
  m = s.match(/mega\.nz\/embed\/([^#\s]+)(#.+)?/i);
  if (m) return `https://mega.nz/file/${m[1]}${m[2] || ''}`;
  // yourupload embed
  m = s.match(/yourupload\.com\/embed\/([a-z0-9]+)/i);
  if (m) return `https://www.yourupload.com/watch/${m[1]}`;
  return s;
}

async function resolveHentailaEmbeds(pageUrl) {
  const m = String(pageUrl).match(/hentaila\.com\/media\/([a-z0-9-]+)(?:\/(\d+))?/i);
  if (!m) throw new CmdError('Enlace de HentaiLA invalido.\n> Ejemplo: https://hentaila.com/media/nombre/1', 'NSFW');
  const slug = m[1];
  const ep = m[2] || '1';
  let root;
  try {
    root = await fetchHentailaData(`/media/${slug}/${ep}`);
  } catch (e) {
    throw new CmdError(`No pude abrir el episodio en HentaiLA (HTTP ${e.status || 'error'}).`, 'NSFW');
  }
  const title = root?.media?.title
    ? `${root.media.title} · Ep ${ep}`
    : `HentaiLA ${slug} Ep ${ep}`;
  const embeds = root?.embeds?.SUB || root?.embeds || [];
  const downloads = root?.downloads?.SUB || root?.downloads || [];
  const raw = [];
  for (const e of [...(Array.isArray(downloads) ? downloads : []), ...(Array.isArray(embeds) ? embeds : [])]) {
    const u = typeof e === 'string' ? e : e?.url;
    if (u && /^https?:\/\//i.test(u) && !raw.includes(u)) raw.push(u);
  }
  const urls = [];
  const seen = new Set();
  for (const u of raw) {
    const n = normalizeEmbedUrl(u);
    if (n && !seen.has(n)) { seen.add(n); urls.push(n); }
    if (u && !seen.has(u)) { seen.add(u); urls.push(u); }
  }
  // Prefer hosts yt-dlp / direct scrape handle well
  const score = (u) => {
    const s = String(u);
    if (/\.mp4(\?|$)/i.test(s)) return 0;
    if (/mp4upload\.com/i.test(s)) return 1;
    if (/voe\.sx|streamwish|filemoon|dood|ghbrisk|streamtape/i.test(s)) return 2;
    if (/yourupload|vidhide|ryderjet/i.test(s)) return 3;
    if (/mega\.nz/i.test(s)) return 5;
    if (/dotanborito|cdn\./i.test(s)) return 6;
    return 4;
  };
  urls.sort((a, b) => score(a) - score(b));
  return { title, urls, pageUrl: `https://hentaila.com/media/${slug}/${ep}` };
}

async function searchSite(siteKey, query) {
  const q = String(query || '').trim();
  if (!q) throw usageErr('Escribe que quieres buscar.');
  if (siteKey === 'ph') return searchPornhub(q);
  if (siteKey === 'xnxx') return searchXnxx(q);
  if (siteKey === 'hentaila') return searchHentaila(q);
  throw new CmdError('Sitio no soportado.', 'NSFW');
}

async function downloadUrl(ctx, name, url) {
  if (/hentaila\.com/i.test(url)) {
    const { title, urls, pageUrl } = await resolveHentailaEmbeds(url);
    if (!urls.length) throw new CmdError('No encontre servidores de video en esa pagina.', 'NSFW');

    let lastErr = null;
    for (const embed of urls.slice(0, 8)) {
      try {
        // 1) Si es mp4upload (o similar), sacar .mp4 directo
        let direct = null;
        if (/mp4upload\.com/i.test(embed) || /yourupload\.com/i.test(embed)) {
          direct = await resolveDirectMp4(embed);
        }
        if (/\.mp4(\?|$)/i.test(embed)) direct = embed;

        if (direct) {
          const buf = await getBuf(direct, {
            timeout: 120000,
            headers: {
              ...UA,
              referer: embed,
              origin: 'https://www.mp4upload.com',
            },
          });
          if (!buf || buf.length < 50000) throw new Error('Archivo vacio o incompleto');
          if (buf.length > cfg.maxFileMB * 1024 * 1024) {
            throw new CmdError('El video pesa demasiado para WhatsApp.', 'NSFW');
          }
          const file = tmpFile('mp4');
          fs.writeFileSync(file, buf);
          try {
            const rows = [['Fuente', name], ['Titulo', clip(title, 70)], ['Enlace', pageUrl]];
            await ctx.card({ title: name, rows, video: { url: file }, forward: true });
            return;
          } finally {
            rm(file);
          }
        }

        // 2) yt-dlp sobre el embed
        const { file, meta } = await ytdlp(embed, 'video');
        try {
          if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) {
            throw new CmdError('El video pesa demasiado para WhatsApp.', 'NSFW');
          }
          const rows = [['Fuente', name]];
          rows.push(['Titulo', clip(meta.title || title, 70)]);
          if (meta.duration) rows.push(['Duracion', meta.duration]);
          rows.push(['Enlace', pageUrl]);
          await ctx.card({ title: name, rows, video: { url: file }, forward: true });
          return;
        } finally {
          rm(file);
        }
      } catch (e) {
        lastErr = e;
      }
    }
    throw new CmdError(
      `No pude descargar el video de HentaiLA.\n> ${clip(lastErr?.message || 'Sin servidores validos', 140)}`,
      'NSFW',
    );
  }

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

function formatResults(siteName, query, results) {
  const left = Math.max(1, Math.ceil(TTL / 60000));
  let text = `𓆩✦𓆪 ${siteName.toUpperCase()}\n`;
  text += `────────────────\n`;
  text += `> ✎ Busqueda » *${clip(query, 40)}*\n`;
  text += `> ✎ Resultados » *${results.length}*\n\n`;
  results.forEach((r, i) => {
    const n = String(i + 1).padStart(2, '0');
    const extra = r.uploader ? ` · ${clip(r.uploader, 18)}` : '';
    text += `│ ❀ *${n}* · ${clip(r.title, 52)}\n`;
    text += `│    ˚ʚ ${r.duration || '-'}${extra} ɞ˚\n`;
  });
  text += `\n────────────────\n`;
  text += `> ✎ Elige » *.nspick 1-${results.length}*\n`;
  text += `> ✎ Varios hasta que caduque\n`;
  text += `> ✎ Tiempo » *~${left} min*\n`;
  text += `𓆩✦𓆪`;
  return text;
}

async function nsfwCmd(ctx, siteKey) {
  const site = SITE[siteKey];
  const raw = (ctx.text || ctx.quoted?.text || '').trim();

  if (!raw) {
    await ctx.send({
      text:
        `𓆩✦𓆪 ${site.name.toUpperCase()}\n` +
        `────────────────\n` +
        `> ✎ .${site.cmd} <busqueda>\n` +
        `> ✎ .${site.cmd} <enlace>\n` +
        `> ✎ Luego *.nspick 1-10*`,
    }, { quoted: ctx.m });
    return;
  }

  if (isUrl(raw)) {
    const u = raw.match(/https?:\/\/\S+/i)[0];
    return downloadUrl(ctx, site.name, u);
  }


  const results = await searchSite(siteKey, raw);
  savePending(ctx, { results, site: siteKey, query: raw });
  await ctx.send({ text: formatResults(site.name, raw, results) }, { quoted: ctx.m });
}

async function nspick(ctx) {
  const data = loadPending(ctx);
  if (!data || !data.results?.length) {
    throw new CmdError(
      'No tienes busqueda pendiente.\n' +
      '> Usa primero *.ph* o *.xnxx* con una busqueda.\n' +
      '> Luego *.nspick 1-10* (puedes elegir varios).',
      'NSFW',
    );
  }

  const n = Number(ctx.args[0]);
  if (!Number.isInteger(n) || n < 1 || n > data.results.length) {
    throw usageErr(`Elige un numero del 1 al ${data.results.length}.\n> Ejemplo: .nspick 3`);
  }

  const item = data.results[n - 1];
  const site = SITE[data.site];
  // NO borrar pending: se pueden pedir varios hasta que caduque

  await ctx.send({
    text: `𓆩✦𓆪 DESCARGANDO\n────────────────\n> ✎ *#${n}* · ${clip(item.title, 60)}\n> ✎ ${site.name}`,
  }, { quoted: ctx.m }).catch(() => {});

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
    `│ ✦ *nspick* <1-10>\n│    ˚ʚ Elige uno o varios resultados ɞ˚\n│\n` +
    `│ ✦ *nsfw* on | off\n│    ˚ʚ Activa o apaga NSFW en el grupo ɞ˚\n│\n` +
    `│ ✦ *menu2*\n│    ˚ʚ Este menu (oculto) ɞ˚\n│\n` +
    `│ ✦ Reacciones GIF\n│    ˚ʚ .fuck .kiss .hug .blowjob .spank... ɞ˚\n│    ˚ʚ ~30 comandos · menciona a alguien ɞ˚\n\n` +
    `> ✎ Oculto del menu principal\n` +
    `> ✎ Busca → lista → *.nspick N* (varios hasta 10 min)`;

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
    desc: 'Elige un video de la ultima busqueda NSFW (puedes varios)',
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
    usage: '<busqueda | enlace>',
    desc: 'Busca o descarga videos de HentaiLA',
    run: (ctx) => nsfwCmd(ctx, 'hentaila'),
  },
];
