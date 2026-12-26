import fs from 'node:fs';
import yts from 'yt-search';
import { getJson, getText } from '../lib/http.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { ytdlp, rm } from '../lib/media.js';
import { findAudio } from '../lib/musicfind.js';
import { cfg } from '../config.js';
import { clip } from '../lib/fmt.js';

const SPOT = /open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/([A-Za-z0-9]+)/i;
const APPLE = /music\.apple\.com\/[a-z]{2}\/album\/[^/]+\/\d+\?i=(\d+)|music\.apple\.com\/[a-z]{2}\/song\/[^/]+\/(\d+)/i;

// Búsqueda en paralelo de la letra/metadata y la canción en YouTube
async function fromYouTube(query) {
  const r = await yts(query);
  const v = r.videos?.[0];
  if (!v) throw new CmdError('No encontré esa canción.', 'MUSICA');
  return { url: v.url, title: v.title, seconds: v.seconds, duration: v.timestamp, author: v.author?.name || '—' };
}

async function sendTrack(ctx, { title, artist, album, duration, link, source, image }) {
  const rows = [['Título', clip(title, 70)]];
  if (artist) rows.push(['Artista', clip(artist, 50)]);
  if (album) rows.push(['Álbum', clip(album, 50)]);
  if (duration) rows.push(['Duración', duration]);
  rows.push(['Fuente', source], ['Enlace', link]);
  return ctx.card({ title: source, rows, image: image ? { url: image } : undefined, foot: false, forward: true });
}

export default [
  {
    name: 'audius', aliases: ['audiusmusic'], cat: 'descargas', usage: '<nombre de la canción>', desc: 'Descarga música gratis de Audius (sin clave)',
    run: async (ctx) => {
      const q = (ctx.text || '').trim();
      if (!q) throw usageErr('Escribe el nombre de la canción. Ej: .audius nombre');
      const APP = 'SHARKNEX';
      const r = await fetch(`https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=${APP}`, { signal: AbortSignal.timeout(10000) }).then((x) => x.json()).catch(() => null);
      const t = r?.data?.[0];
      if (!t) throw new CmdError(`No encontré "${q}" en Audius.`, 'AUDIUS');
      const stream = `https://api.audius.co/v1/tracks/${t.id}/stream?app_name=${APP}`;
      const buf = await getBuf(stream, { timeout: 60000 }).catch(() => null);
      if (!buf || buf.length < 2000) throw new CmdError('No pude descargar esa canción de Audius.', 'AUDIUS');
      const artist = t.user?.name || '—';
      const cap = `✦ *AUDIUS*\n> ✎ Título: *${t.title}*\n> ✎ Artista: *${artist}*\n> ✎ Duración: *${Math.round((t.duration || 0) / 60)} min*\n> ✎ Enlace: ${t.permalink ? `https://audius.co${t.permalink}` : '—'}`;
      await ctx.send({ image: t.artwork?.['480x480'] ? await getBuf(t.artwork['480x480']).catch(() => null) : undefined, caption: cap }, { quoted: ctx.m }).catch(() => ctx.send({ text: cap }, { quoted: ctx.m }));
      await ctx.send({ audio: buf, mimetype: 'audio/mpeg', fileName: `${t.title}.mp3` }, { quoted: ctx.m });
    },
  },
  {
    name: 'musica', aliases: ['cancion', 'mp3', 'bajarmusica'], cat: 'descargas', usage: '<nombre o enlace>', desc: 'Canción completa, rápida (YouTube y SoundCloud a la vez)',
    run: async (ctx) => {
      const raw = (ctx.text || ctx.quoted?.text || '').trim();
      if (!raw) throw usageErr('Escribe el nombre de la canción o pega un enlace.');
      const got = await findAudio(raw, raw.match(/https?:\/\/\S+/)?.[0] || null);
      const meta = got.meta || {};
      try {
        // foto y datos de la canción + audio, todo a la vez para que llegue rápido
        const thumb = meta.thumbnail ? await getBuf(meta.thumbnail, { timeout: 8000 }).catch(() => null) : null;
        const cap = `✦ *${(meta.title || raw).slice(0, 120)}*\n> ✎ Artista: *${meta.uploader || '—'}*\n> ✎ Duración: *${meta.duration_string || '—'}*`;
        await Promise.all([
          thumb && thumb.length > 500 ? ctx.send({ image: thumb, caption: cap }, { quoted: ctx.m }) : ctx.send({ text: cap }, { quoted: ctx.m }),
          ctx.send({ audio: { url: got.file }, mimetype: 'audio/mp4', fileName: `${(meta.title || raw).slice(0, 80)}.m4a` }, { quoted: ctx.m }),
        ]);
      } finally { rm(got.file); }
    },
  },
  {
    name: 'snap', aliases: ['snapmusica', 'snapaudio'], cat: 'descargas', usage: '<enlace o nombre de la canción>', desc: 'Música de cualquier sitio, con portada',
    run: async (ctx) => {
      const raw = (ctx.text || ctx.quoted?.text || '').trim();
      if (!raw) throw usageErr('Pega un enlace o escribe el nombre de la canción.');
      const link = raw.match(/https?:\/\/\S+/i)?.[0];
      let file; let meta;
      const got = await findAudio(raw, link);
      ({ file, meta } = got);
      try {
        const rows = [['Título', clip(meta.title || raw, 70)]];
        if (meta.uploader) rows.push(['Autor', clip(meta.uploader, 50)]);
        if (meta.duration) rows.push(['Duración', meta.duration]);
        rows.push(['Enlace', link || raw]);
        await ctx.card({ title: 'Snap música', rows, image: meta.thumb ? { url: meta.thumb } : undefined, foot: false, forward: true });
        await ctx.send({ audio: { url: file }, mimetype: 'audio/mp4', fileName: `${(meta.title || raw).slice(0, 80)}.m4a` }, { quoted: ctx.m });
      } finally { rm(file); }
    },
  },
  {
    name: 'spotify', aliases: ['sp', 'spot'], cat: 'descargas', usage: '<enlace de Spotify o nombre>', desc: 'Canción de Spotify (audio desde YouTube)',
    run: async (ctx) => {
      const raw = ctx.text || ctx.quoted?.text || '';
      if (!raw) throw usageErr('Pega un enlace de Spotify o escribe el nombre de la canción.');
      let name = raw; let link = raw;
      const m = raw.match(SPOT);
      if (m) {
        // título de la canción desde la ficha pública de Spotify (oEmbed)
        const o = await getJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${m[1]}`)}`, { timeout: 10000 }).catch(() => null);
        name = o?.title || name;
        link = `https://open.spotify.com/track/${m[1]}`;
      }
      const v = await fromYouTube(`${name} audio`);
      const card = sendTrack(ctx, { title: name, duration: v.duration, link, source: 'Spotify', image: null });
      const { file, meta } = await ytdlp(v.url, 'audio');
      try {
        await card;
        await ctx.send({ audio: { url: file }, mimetype: 'audio/mp4', fileName: `${name}.m4a` }, { quoted: ctx.m });
      } finally { rm(file); }
    },
  },
  {
    name: 'apple', aliases: ['am', 'applemusic'], cat: 'descargas', usage: '<enlace de Apple Music o nombre>', desc: 'Canción completa con la ficha de Apple Music',
    run: async (ctx) => {
      const raw = ctx.text || ctx.quoted?.text || '';
      if (!raw) throw usageErr('Pega un enlace de Apple Music o escribe el nombre de la canción.');
      const id = raw.match(APPLE)?.[1] || raw.match(APPLE)?.[2];
      const j = id
        ? await getJson(`https://itunes.apple.com/lookup?id=${id}&country=us`, { timeout: 10000 }).catch(() => null)
        : await getJson(`https://itunes.apple.com/search?term=${encodeURIComponent(raw)}&entity=song&limit=1&country=us`, { timeout: 10000 }).catch(() => null);
      const t = j?.results?.find((r) => r.previewUrl) || j?.results?.[0];
      if (!t) throw new CmdError('No encontré esa canción en Apple Music.', 'APPLE');
      const image = t.artworkUrl100?.replace('100x100', '600x600');
      const name = `${t.artistName} ${t.trackName}`;
      // canción completa: se busca en YouTube con la ficha de Apple Music
      let v = null;
      try { v = await fromYouTube(`${name} audio`); } catch { v = null; }
      if (!v) {
        await sendTrack(ctx, { title: t.trackName, artist: t.artistName, album: t.collectionName, duration: t.trackTimeMillis ? `${Math.round(t.trackTimeMillis / 60000)} min` : '', link: t.trackViewUrl, source: 'Apple Music', image });
        if (t.previewUrl) await ctx.send({ audio: { url: t.previewUrl }, mimetype: 'audio/mp4', fileName: `${t.trackName}.m4a` }, { quoted: ctx.m });
        return;
      }
      const card = sendTrack(ctx, { title: t.trackName, artist: t.artistName, album: t.collectionName, duration: v.duration, link: t.trackViewUrl, source: 'Apple Music', image });
      const { file } = await ytdlp(v.url, 'audio');
      try {
        await card;
        await ctx.send({ audio: { url: file }, mimetype: 'audio/mp4', fileName: `${name}.m4a` }, { quoted: ctx.m });
      } finally { rm(file); }
    },
  },
  {
    name: 'snap2', aliases: ['snaptube', 'snapvideo'], cat: 'descargas', usage: '<enlace>', desc: 'Descarga video de cualquier sitio compatible',
    run: async (ctx) => {
      const u = (ctx.text || ctx.quoted?.text || '').match(/https?:\/\/\S+/i)?.[0];
      if (!u) throw usageErr('Pásame el enlace del video.');
      const { file, meta } = await ytdlp(u, 'video');
      try {
        if (fs.statSync(file).size > cfg.maxFileMB * 1024 * 1024) throw new CmdError('El video pesa demasiado para WhatsApp.', 'SNAP');
        const rows = [['Título', clip(meta.title || 'Video', 70)]];
        if (meta.uploader) rows.push(['Autor', meta.uploader]);
        if (meta.duration) rows.push(['Duración', meta.duration]);
        rows.push(['Enlace', u]);
        await ctx.card({ title: 'Snap', rows, video: { url: file } });
      } finally { rm(file); }
    },
  },
];
