import fs from 'node:fs';
import yts from 'yt-search';
import { cfg } from '../config.js';
import { getJson, getText, getBuf } from '../lib/http.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { ytdlp, rm, ffmpeg, tmpFile } from '../lib/media.js';
import { clip, nf, card } from '../lib/fmt.js';
import { imageSearch } from '../lib/imgsearch.js';
import { findAudio } from '../lib/musicfind.js';
import { sendAlbum } from '../lib/album.js';
import { isAnimatedWebp } from '../lib/ssaudio.js';

const YT = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/i;
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s || '');

// Datos del video con la API oficial (título, canal, duración, vistas, miniatura)
const isoSec = (d = '') => { const m = d.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/); return (+m?.[1] || 0) * 3600 + (+m?.[2] || 0) * 60 + (+m?.[3] || 0); };
async function ytDetails(id) {
  const r = await getJson(`https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics&id=${id}&key=${cfg.youtubeKey}`, { timeout: 10000 }).catch(() => null);
  const it = r?.items?.[0];
  if (!it) return null;
  const sec = isoSec(it.contentDetails?.duration);
  return {
    id, title: it.snippet.title, url: `https://youtu.be/${id}`, seconds: sec,
    duration: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`,
    thumb: it.snippet.thumbnails?.high?.url || it.snippet.thumbnails?.default?.url,
    author: it.snippet.channelTitle, views: Number(it.statistics?.viewCount || 0), ago: '',
  };
}
async function resolveVideo(q) {
  const m = q.match(YT);
  if (m && cfg.youtubeKey) { const d = await ytDetails(m[1]); if (d) return d; }
  let v;
  if (m) v = await yts({ videoId: m[1] });
  else v = (await yts(q)).videos?.[0];
  if (!v) throw new CmdError('No encontré nada con esa búsqueda.', 'DESCARGAS');
  return {
    id: v.videoId, title: v.title, url: v.url || `https://youtu.be/${v.videoId}`, seconds: v.seconds ?? 0,
    duration: v.timestamp || '--:--', thumb: v.thumbnail || v.image, author: v.author?.name || '—', views: v.views, ago: v.ago,
  };
}

const infoRows = (v) => [['Título', v.title], ['Duración', v.duration], ['Canal', v.author], ['Vistas', v.views != null ? nf(v.views) : '—'], ['Enlace', v.url]];

// Búsqueda oficial con YouTube Data API (si hay YOUTUBE_API_KEY): convierte el nombre en un enlace de video
async function ytApiUrl(q) {
  if (!cfg.youtubeKey || /https?:\/\//.test(q)) return q;
  const r = await getJson(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=1&q=${encodeURIComponent(q)}&key=${cfg.youtubeKey}`, { timeout: 8000 }).catch(() => null);
  const id = r?.items?.[0]?.id?.videoId;
  return id ? `https://www.youtube.com/watch?v=${id}` : q;
}

async function youtubeCore(ctx, kind) {
  const q = ctx.text || ctx.quoted?.text;
  if (!q) throw usageErr('Dime el nombre de la canción o pega un enlace de YouTube.');
  const v = await resolveVideo(await ytApiUrl(q));
  const limit = kind === 'audio' ? cfg.maxAudioSeconds : cfg.maxVideoSeconds;
  if (v.seconds > limit) throw new CmdError(`Dura ${v.duration}. El máximo es ${Math.round(limit / 60)} min.`, 'DESCARGAS');

  // la tarjeta con título, duración y enlace sale YA, mientras descarga
  // Ficha con imagen, título y duración. Nunca lanza error (si falla, no cambia al audio de SoundCloud).
  const infoP = (async () => {
    const title = kind === 'audio' ? 'Play' : 'Video';
    const rows = [
      ['Título', String(v.title || '—')],
      ['Duración', String(v.duration || '—')],
      ['Canal', String(v.author || '—')],
      ['Vistas', v.views ? String(nf(v.views)) : '—'],
      ['Enlace', String(v.url || '')],
    ];
    const caption = `✦ *${title}*\n\n` + rows.map(([k, val]) => `> ✎ ${k}: *${val}*`).join('\n');
    const tb = v.thumb ? await getBuf(v.thumb, { timeout: 8000 }).catch(() => null) : null;
    if (tb && tb.length > 500) {
      const m = await ctx.send({ image: tb, caption }, { quoted: ctx.m, forward: true }).catch(() => null);
      if (m) return m;
    }
    return ctx.send({ text: caption }, { quoted: ctx.m, forward: true }).catch(() => null);
  })().catch((e) => { console.error('play ficha:', e?.message || e); return null; });
  let file;
  if (kind === 'audio') {
    const got = await findAudio(v.title, v.url);
    file = got.file;
  } else {
    ({ file } = await ytdlp(v.url, kind));
  }
  try {
    if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) throw new CmdError('El archivo pesa demasiado para WhatsApp.', 'DESCARGAS');
    const cardMsg = await infoP;
    if (kind === 'audio') await ctx.send({ audio: { url: file }, mimetype: 'audio/mp4', fileName: `${v.title}.m4a` }, { quoted: cardMsg || ctx.m });
    else await ctx.send({ video: fs.readFileSync(file), mimetype: 'video/mp4', caption: `𓆩☪\uFE0E𓆪 ${v.title}` });
  } finally { rm(file); }
}

async function viaYtdlp(ctx, name, hosts) {
  const u = ctx.text || ctx.quoted?.text?.match(/https?:\/\/\S+/)?.[0];
  if (!isUrl(u) || !hosts.test(u)) throw usageErr(`Pásame un enlace válido de ${name}.`);
  const { file, meta } = await ytdlp(u, 'video');
  try {
    if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) throw new CmdError('El video pesa demasiado para WhatsApp.', 'DESCARGAS');
    const rows = [['Fuente', name]];
    if (meta.title) rows.push(['Título', clip(meta.title, 70)]);
    if (meta.uploader) rows.push(['Autor', meta.uploader]);
    if (meta.duration) rows.push(['Duración', meta.duration]);
    rows.push(['Enlace', u]);
    await ctx.card({ title: name, rows, video: { url: file } });
  } finally { rm(file); }
}

async function youtube(ctx, kind) {
  try {
    return await youtubeCore(ctx, kind); // solo YouTube
  } catch (e) {
    if (e?.user) throw e;
    const txt = String(e?.message || e);
    // YouTube bloquea la descarga desde el servidor: se avisa con el enlace, sin el error técnico
    if (/player response|Sign in|confirm you|bot|429|Forbidden|403|HTTP Error/i.test(txt)) {
      throw new CmdError('YouTube bloqueó la descarga desde este servidor. Puedes escucharla o verla aquí: ' + (ctx.lastYtUrl || 'busca el título en YouTube'), 'PLAY');
    }
    throw e;
  }
}

// ───────── TikTok ─────────
const abs = (u) => (u?.startsWith('/') ? `https://www.tikwm.com${u}` : u);

// Búsqueda: primero la API de tikwm; si falla, se buscan enlaces de TikTok en Bing
async function tiktokSearch(q, n) {
  const out = [];
  const add = (u) => { if (u && !out.includes(u) && out.length < n) out.push(u); };
  const s1 = await getJson(`https://www.tikwm.com/api/feed/search?keywords=${encodeURIComponent(q)}&count=${n}&cursor=0`, { timeout: 12000 }).catch(() => null);
  for (const v of s1?.data?.videos || []) add(`https://www.tiktok.com/@${v.author?.unique_id}/video/${v.video_id}`);
  if (out.length >= n) return out;
  const re = /https?:\/\/(?:www\.)?tiktok\.com\/@[\w.-]+\/(?:video|photo)\/\d+/g;
  for (const url of [`https://html.duckduckgo.com/html/?q=${encodeURIComponent(`site:tiktok.com ${q}`)}`, `https://www.bing.com/search?q=${encodeURIComponent(`tiktok ${q}`)}`]) {
    const html = await getText(url, { timeout: 12000 }).catch(() => '');
    for (const m of html.matchAll(re)) add(decodeURIComponent(m[0]).replace(/&amp;/g, '&'));
    if (out.length >= n) break;
  }
  return out;
}

// Fotos de una publicación de imágenes: se leen de la página de TikTok
async function tiktokPhotos(u) {
  const html = await getText(u, { timeout: 15000 }).catch(() => '');
  const urls = [];
  const isPhotos = /"imagePost"/.test(html);
  for (const m of (isPhotos ? html.matchAll(/"imageURL":\{"urlList":\[([^\]]+)\]/g) : [])) { const list = [...m[1].matchAll(/"(https:[^"]+)"/g)].map((x) => x[1]); const x = list.length ? (list.find((u) => /webp/i.test(u) && !/jpe?g/i.test(u)) || list[0]).replace(/\\u002F/g, '/') : null; if (x && !urls.includes(x)) urls.push(x); }
  return urls.slice(0, 5);
}

// Publicación de fotos: se manda como álbum (como Pinterest) y el audio aparte
async function sendPhotoPost(ctx, urls, caption, musicUrl) {
  const bufs = (await Promise.all(urls.map((x) => getBuf(x, { timeout: 12000 }).catch(() => null)))).filter((b) => b && b.length > 500);
  // imágenes animadas (WebP con movimiento) se mandan como video para conservar el movimiento
  const fijas = []; let enviado = false;
  for (const b of bufs) {
    if (isAnimatedWebp(b)) {
      const inp = tmpFile('webp'); const out = tmpFile('mp4');
      fs.writeFileSync(inp, b);
      try {
        await ffmpeg(['-i', inp, '-movflags', 'faststart', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', out], { timeout: 120000 });
        await ctx.send({ video: fs.readFileSync(out), mimetype: 'video/mp4', caption }, { quoted: ctx.m }); enviado = true;
      } catch { fijas.push(b); } finally { rm(inp, out); }
    } else fijas.push(b);
  }
  if (fijas.length) await sendAlbum(ctx.sock, ctx.chat, fijas, { caption: enviado ? undefined : caption, quoted: ctx.m });
  if (musicUrl) {
    const raw = await getBuf(musicUrl, { timeout: 15000 }).catch(() => null);
    if (raw && raw.length > 500) {
      // se convierte a MP3 estándar para que WhatsApp lo reproduzca siempre
      const inp = tmpFile('bin'); const out = tmpFile('mp3');
      fs.writeFileSync(inp, raw);
      try {
        await ffmpeg(['-i', inp, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100', '-ac', '2', out]);
        const mp3 = fs.readFileSync(out);
        if (mp3.length > 500) await ctx.send({ audio: mp3, mimetype: 'audio/mpeg', fileName: 'audio.mp3' }, { quoted: ctx.m });
      } catch { /* sin audio convertible */ } finally { rm(inp, out); }
    }
  }
  return bufs.length > 0;
}

// Descarga un TikTok: tikwm (sin marca de agua); si falla, yt-dlp
async function tiktokVideo(ctx, u) {
  let d = null;
  try {
    const j = await getJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(u)}&hd=0`, { timeout: 8000 });
    if (j?.code === 0) d = j.data;
  } catch { /* respaldo */ }
  // todo en UN mensaje: el video con la ficha como pie
  const fichaRows = (title, author, dur) => { const r = [['Título', clip(title || 'TikTok', 70)]]; if (author) r.push(['Autor', author]); if (dur) r.push(['Duración', dur]); r.push(['Enlace', u]); return r; };
  if (d && d.images?.length) {
    const cap = card({ title: 'TikTok', rows: fichaRows(d.title, d.author?.nickname, '') });
    await sendPhotoPost(ctx, d.images.slice(0, 10).map(abs), cap, d.music ? abs(d.music) : null);
    return;
  }
  if (d?.hdplay || d?.play) {
    const caption = card({ title: 'TikTok', rows: fichaRows(d.title, d.author?.nickname, d.duration ? `${d.duration}s` : '') });
    return ctx.send({ video: { url: abs(d.play || d.hdplay) }, mimetype: 'video/mp4', caption }, { quoted: ctx.m });
  }
  const fotos = await tiktokPhotos(u);
  if (fotos.length) {
    const html = await getText(u, { timeout: 15000 }).catch(() => '');
    const music = html.match(/"playUrl":"(https:[^"]+)"/)?.[1]?.replace(/\\u002F/g, '/');
    await sendPhotoPost(ctx, fotos, card({ title: 'TikTok', rows: fichaRows('Fotos', '', '') }), music || null);
    return;
  }
  const { file, meta } = await ytdlp(u, 'video');
  try {
    if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) throw new CmdError('El video pesa demasiado para WhatsApp.', 'TIKTOK');
    const caption = card({ title: 'TikTok', rows: fichaRows(meta.title, meta.uploader, meta.duration) });
    await ctx.send({ video: fs.readFileSync(file), mimetype: 'video/mp4', caption }, { quoted: ctx.m });
  } finally { rm(file); }
}

async function tiktok(ctx) {
  const raw = ctx.text || ctx.quoted?.text || '';
  const link = raw.match(/https?:\/\/\S+/)?.[0];
  if (link) {
    if (!/tiktok\.com|vt\.tiktok|vm\.tiktok/i.test(link)) throw usageErr('Pásame un enlace de TikTok o escribe qué buscar.');
    return tiktokVideo(ctx, link);
  }
  if (!raw) throw usageErr('Pásame un enlace de TikTok o escribe qué buscar.');
  const [u] = await tiktokSearch(raw, 1);
  if (!u) throw new CmdError('No encontré videos de TikTok con esa búsqueda.', 'TIKTOK');
  return tiktokVideo(ctx, u);
}

async function tiktoksearch(ctx) {
  const raw = (ctx.text || '').trim();
  if (!raw) throw usageErr('Escribe qué buscar en TikTok. Puedes poner un número al final (1 a 5).');
  const m = raw.match(/^(.*?)(?:\s+(\d))?$/s);
  const q = m[1].trim(); const n = Math.min(5, Math.max(1, Number(m[2]) || 3));
  const urls = await tiktokSearch(q, n);
  if (!urls.length) throw new CmdError('No encontré videos de TikTok con esa búsqueda.', 'TIKTOK');
  await ctx.card({ title: 'TikTok', rows: [['Búsqueda', clip(q, 60)], ['Videos', urls.length]], foot: false }).catch(() => {});
  for (const u of urls) await tiktokVideo(ctx, u).catch(() => {});
}

// ───────── Pinterest ─────────
async function pinSearch(q) {
  const data = JSON.stringify({ options: { query: q, scope: 'pins', rs: 'typed' }, context: {} });
  const url = `https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=${encodeURIComponent(`/search/pins/?q=${q}`)}&data=${encodeURIComponent(data)}`;
  const j = await getJson(url, { headers: { 'x-requested-with': 'XMLHttpRequest', referer: 'https://www.pinterest.com/' } });
  return (j?.resource_response?.data?.results || [])
    .filter((r) => r?.images?.orig?.url)
    .map((r) => ({ title: (r.grid_title || r.title || r.description || '').trim(), img: r.images.orig.url, link: `https://www.pinterest.com/pin/${r.id}/` }));
}

async function pinterest(ctx) {
  const raw = ctx.text || ctx.quoted?.text;
  if (!raw) throw usageErr('Dime qué buscar (puedes terminar con un número de 1 a 16) o pega un enlace de Pinterest.');
  if (isUrl(raw) && /pinterest\.|pin\.it/i.test(raw)) {
    const html = await getText(raw);
    const img = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i)?.[1];
    const title = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i)?.[1] || 'Pin';
    if (!img) throw new CmdError('No pude sacar la imagen de ese pin.', 'PINTEREST');
    return ctx.card({ title: 'Pinterest', rows: [['Título', clip(title, 70)], ['Enlace', raw]], image: { url: img.replace(/&amp;/g, '&') }, forward: true });
  }
  const m = raw.match(/^(.*?)(?:\s+(\d{1,2}))?$/s);
  const q = m[1].trim(); const n = Math.min(16, Math.max(1, Number(m[2]) || 16));
  let imgs;
  try { imgs = await imageSearch(q, n); } catch (e) { throw new CmdError(e.message, 'PINTEREST'); }
  const caption = card({ title: 'Pinterest', rows: [['Búsqueda', clip(q, 50)], ['Imágenes', imgs.length], ['Enlace', `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(q)}`]], foot: false });
  await sendAlbum(ctx.sock, ctx.chat, imgs.map((i) => i.buf), { caption, quoted: ctx.m });
}

export default [
  { name: 'dl', aliases: ['descargar', 'download'], cat: 'descargas', usage: '<enlace>', desc: 'Descarga video de cualquier red o sitio compatible', run: (c) => viaYtdlp(c, 'Descarga', /^https?:\/\//i) },
  { name: 'x', aliases: ['twitter'], cat: 'descargas', usage: '<enlace>', desc: 'Descarga videos de X (Twitter)', run: (c) => viaYtdlp(c, 'X', /(twitter|x)\.com\//i) },
  { name: 'reddit', cat: 'descargas', usage: '<enlace>', desc: 'Descarga videos de Reddit', run: (c) => viaYtdlp(c, 'Reddit', /reddit\.com|redd\.it/i) },
  { name: 'vimeo', cat: 'descargas', usage: '<enlace>', desc: 'Descarga videos de Vimeo', run: (c) => viaYtdlp(c, 'Vimeo', /vimeo\.com/i) },
  { name: 'play', aliases: ['musica', 'song', 'ytmp3', 'yta'], cat: 'descargas', usage: '<canción o enlace>', desc: 'Música de YouTube: título, duración y enlace', run: (c) => youtube(c, 'audio') },
  { name: 'mp4', aliases: ['descargarmp4'], cat: 'descargas', usage: '<enlace o nombre>', desc: 'Manda el video como MP4 (cualquier enlace, o busca por nombre)',
    run: async (c) => {
      const link = (c.text || c.quoted?.text || '').match(/https?:\/\/\S+/)?.[0];
      if (!link) return youtube(c, 'video');
      const { file, meta } = await ytdlp(link, 'video');
      try {
        if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) throw new CmdError('El video pesa demasiado para WhatsApp.', 'MP4');
        await c.send({ video: fs.readFileSync(file), mimetype: 'video/mp4', caption: `✦ *${(meta.title || 'Video').slice(0, 100)}*${meta.uploader ? `\n> ✎ Autor: *${meta.uploader}*` : ''}` }, { quoted: c.m });
      } finally { rm(file); }
    } },
  { name: 'play2', aliases: ['video', 'ytmp4', 'ytv'], cat: 'descargas', usage: '<video o enlace>', desc: 'Video de YouTube con su información', run: (c) => youtube(c, 'video') },
  { name: 'tiktok', aliases: ['tt', 'ttdl'], cat: 'descargas', usage: '<enlace o búsqueda>', desc: 'Manda el video de TikTok (sin marca de agua)', run: tiktok },
  { name: 'tiktoksearch', aliases: ['ttsearch', 'buscartt'], cat: 'descargas', usage: '<búsqueda> [1-5]', desc: 'Busca y manda varios videos de TikTok', run: tiktoksearch },
  { name: 'instagram', aliases: ['ig', 'insta'], cat: 'descargas', usage: '<enlace>', desc: 'Descarga videos de Instagram', run: (c) => viaYtdlp(c, 'Instagram', /instagram\.com/i) },
  { name: 'facebook', aliases: ['fb'], cat: 'descargas', usage: '<enlace>', desc: 'Descarga videos de Facebook', run: (c) => viaYtdlp(c, 'Facebook', /facebook\.com|fb\.watch/i) },
  { name: 'pinterest', aliases: ['pin', 'imagenes'], cat: 'descargas', usage: '<búsqueda> [1-16]', desc: 'Álbum de hasta 16 imágenes de Pinterest', run: pinterest },
];
