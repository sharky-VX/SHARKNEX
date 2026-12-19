import fs from 'node:fs';
import yts from 'yt-search';
import { cfg } from '../config.js';
import { getJson, getText } from '../lib/http.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { ytdlp, rm } from '../lib/media.js';
import { clip, nf, card } from '../lib/fmt.js';
import { imageSearch } from '../lib/imgsearch.js';
import { sendAlbum } from '../lib/album.js';

const YT = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/i;
const isUrl = (s) => /^https?:\/\/\S+$/i.test(s || '');

async function resolveVideo(q) {
  const m = q.match(YT);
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

async function youtube(ctx, kind) {
  const q = ctx.text || ctx.quoted?.text;
  if (!q) throw usageErr('Dime el nombre de la canción o pega un enlace de YouTube.');
  const v = await resolveVideo(q);
  const limit = kind === 'audio' ? cfg.maxAudioSeconds : cfg.maxVideoSeconds;
  if (v.seconds > limit) throw new CmdError(`Dura ${v.duration}. El máximo es ${Math.round(limit / 60)} min.`, 'DESCARGAS');

  // la tarjeta con título, duración y enlace sale YA, mientras descarga
  const infoP = ctx.card({
    title: kind === 'audio' ? 'Play' : 'Video', rows: infoRows(v),
    image: v.thumb ? { url: v.thumb } : undefined,
    body: `Preparando ${kind === 'audio' ? 'el audio' : 'el video'}...`, foot: false,
  }).catch(() => {});
  const { file } = await ytdlp(v.url, kind);
  try {
    if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) throw new CmdError('El archivo pesa demasiado para WhatsApp.', 'DESCARGAS');
    await infoP;
    if (kind === 'audio') await ctx.send({ audio: { url: file }, mimetype: 'audio/mp4', fileName: `${v.title}.m4a` });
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

// ───────── TikTok ─────────
const abs = (u) => (u?.startsWith('/') ? `https://www.tikwm.com${u}` : u);
async function tiktok(ctx) {
  let u = ctx.text || ctx.quoted?.text?.match(/https?:\/\/\S+/)?.[0];
  if (!u) throw usageErr('Pásame un enlace de TikTok o una búsqueda.');
  if (!isUrl(u)) {
    const s = await getJson(`https://www.tikwm.com/api/feed/search?keywords=${encodeURIComponent(u)}&count=1&cursor=0`).catch(() => null);
    const v = s?.data?.videos?.[0];
    if (!v) throw new CmdError('No encontré videos con esa búsqueda. Pásame un enlace.', 'TIKTOK');
    u = `https://www.tiktok.com/@${v.author?.unique_id}/video/${v.video_id}`;
  }
  let d = null;
  try {
    const j = await getJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(u)}&hd=1`);
    if (j?.code === 0) d = j.data;
  } catch { /* cae al respaldo */ }
  if (!d) {
    // respaldo: yt-dlp (soporta TikTok)
    const { file, meta } = await ytdlp(u, 'video');
    try {
      if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) throw new CmdError('El video pesa demasiado para WhatsApp.', 'TIKTOK');
      const rows = [['Título', clip(meta.title || 'Sin título', 70)]];
      if (meta.uploader) rows.push(['Autor', meta.uploader]);
      if (meta.duration) rows.push(['Duración', meta.duration]);
      rows.push(['Enlace', u]);
      return ctx.card({ title: 'TikTok', rows, video: { url: file } });
    } finally { rm(file); }
  }
  const rows = [['Título', clip(d.title || 'Sin título', 70)], ['Autor', d.author?.nickname || '—'], ['Duración', d.duration ? `${d.duration}s` : '—'], ['Enlace', u]];
  if (d.images?.length) {
    await Promise.all(d.images.slice(0, 5).map((img, i) => ctx.card({ title: 'TikTok', rows: i === 0 ? rows : [['Imagen', `${i + 1}/${Math.min(5, d.images.length)}`]], image: { url: abs(img) }, foot: i === 0 })));
    return;
  }
  await ctx.card({ title: 'TikTok', rows, video: { url: abs(d.hdplay || d.play) } });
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
    return ctx.card({ title: 'Pinterest', rows: [['Título', clip(title, 70)], ['Enlace', raw]], image: { url: img.replace(/&amp;/g, '&') } });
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
  { name: 'play2', aliases: ['video', 'ytmp4', 'ytv'], cat: 'descargas', usage: '<video o enlace>', desc: 'Video de YouTube con su información', run: (c) => youtube(c, 'video') },
  { name: 'tiktok', aliases: ['tt', 'ttdl'], cat: 'descargas', usage: '<enlace o búsqueda>', desc: 'Descarga un TikTok sin marca de agua', run: tiktok },
  { name: 'instagram', aliases: ['ig', 'insta'], cat: 'descargas', usage: '<enlace>', desc: 'Descarga videos de Instagram', run: (c) => viaYtdlp(c, 'Instagram', /instagram\.com/i) },
  { name: 'facebook', aliases: ['fb'], cat: 'descargas', usage: '<enlace>', desc: 'Descarga videos de Facebook', run: (c) => viaYtdlp(c, 'Facebook', /facebook\.com|fb\.watch/i) },
  { name: 'pinterest', aliases: ['pin', 'imagenes'], cat: 'descargas', usage: '<búsqueda> [1-16]', desc: 'Álbum de hasta 16 imágenes de Pinterest', run: pinterest },
];
