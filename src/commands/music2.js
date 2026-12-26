import { getJson, getBuf } from '../lib/http.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { clip } from '../lib/fmt.js';

const UA = { 'user-agent': 'SHARKNEX/1.0 (bot)' };
const t = (ms) => AbortSignal.timeout(ms);

// Internet Archive: canciones completas en MP3
async function archive(q) {
  const s = await getJson(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(`${q} AND mediatype:audio`)}&fl[]=identifier&fl[]=title&fl[]=creator&rows=5&output=json`, { timeout: 10000 }).catch(() => null);
  for (const d of s?.response?.docs || []) {
    const m = await getJson(`https://archive.org/metadata/${d.identifier}`, { timeout: 10000 }).catch(() => null);
    const f = (m?.files || []).find((x) => /\.mp3$/i.test(x.name) && Number(x.size) < 25 * 1024 * 1024);
    if (f) return { title: d.title || f.name, artist: d.creator || '—', url: `https://archive.org/download/${d.identifier}/${encodeURIComponent(f.name)}`, source: 'Internet Archive' };
  }
  return null;
}
// Openverse: audio libre (Creative Commons)
async function openverse(q) {
  const s = await getJson(`https://api.openverse.org/v1/audio/?q=${encodeURIComponent(q)}&page_size=5`, { timeout: 10000 }).catch(() => null);
  const r = (s?.results || []).find((x) => x.url && x.filesize !== undefined ? x.filesize < 25 * 1024 * 1024 : true);
  return r ? { title: r.title || q, artist: r.creator || '—', url: r.url, source: 'Openverse', cover: r.thumbnail } : null;
}

// Respaldo para audio completo: Internet Archive, Openverse y Audius (sin clave)
async function audius(q) {
  const r = await getJson(`https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=SHARKNEX`, { timeout: 10000 }).catch(() => null);
  const t = r?.data?.[0];
  if (!t) return null;
  return { title: t.title, artist: t.user?.name || '—', url: `https://api.audius.co/v1/tracks/${t.id}/stream?app_name=SHARKNEX`, source: 'Audius' };
}
export async function openAudio(q) {
  const hit = (await archive(q)) || (await openverse(q)) || (await audius(q));
  if (!hit) return null;
  const buf = await getBuf(hit.url, { timeout: 60000 }).catch(() => null);
  return buf && buf.length > 2000 ? { ...hit, buf } : null;
}

export default [
  {
    name: 'buscarmusica', aliases: ['bmusica'], cat: 'descargas', usage: '<canción>', desc: 'Busca en Internet Archive y Openverse y manda la canción completa',
    run: async (ctx) => {
      const q = (ctx.text || '').trim();
      if (!q) throw usageErr('Escribe el nombre de la canción.');
      const hit = (await archive(q)) || (await openverse(q));
      if (!hit) throw new CmdError(`No encontré "${q}" en Internet Archive ni Openverse.`, 'BUSCAR');
      const buf = await getBuf(hit.url, { timeout: 60000 }).catch(() => null);
      if (!buf || buf.length < 2000) throw new CmdError('No pude descargar esa canción.', 'BUSCAR');
      const cap = `✦ *${clip(hit.title, 60)}*\n> ✎ Artista: *${hit.artist}*\n> ✎ Fuente: *${hit.source}*`;
      await ctx.send({ audio: buf, mimetype: 'audio/mpeg', fileName: `${clip(hit.title, 60)}.mp3`, caption: cap }, { quoted: ctx.m });
    },
  },
  {
    name: 'letra', aliases: ['lyrics'], cat: 'descargas', usage: '<canción>', desc: 'Letra de la canción (LRCLIB)',
    run: async (ctx) => {
      const q = (ctx.text || '').trim();
      if (!q) throw usageErr('Escribe la canción. Ej: .letra nombre artista');
      const r = await getJson(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, { headers: UA, timeout: 10000 }).catch(() => null);
      const x = (r || []).find((y) => y.plainLyrics);
      if (!x) throw new CmdError(`No encontré la letra de "${q}".`, 'LETRA');
      const lyr = x.plainLyrics.slice(0, 1800);
      await ctx.send({ text: `✦ *${x.trackName}*\n> ✎ Artista: *${x.artistName}*\n\n${lyr}${x.plainLyrics.length > 1800 ? '\n\n…' : ''}` }, { quoted: ctx.m });
    },
  },
  {
    name: 'radio', aliases: ['emisora'], cat: 'descargas', usage: '<nombre de la radio>', desc: 'Busca radios en vivo (Radio Browser)',
    run: async (ctx) => {
      const q = (ctx.text || '').trim();
      if (!q) throw usageErr('Escribe el nombre de la radio.');
      const r = await getJson(`https://all.api.radio-browser.info/json/stations/byname/${encodeURIComponent(q)}?limit=5&hidebroken=true`, { headers: UA, timeout: 10000 }).catch(() => null);
      if (!r?.length) throw new CmdError(`No encontré radios con "${q}".`, 'RADIO');
      await ctx.send({ text: `✦ *RADIOS*\n\n${r.map((s, i) => `> ✎ *${i + 1}.* ${clip(s.name, 40)} · ${s.country || '—'} · ${s.bitrate || '?'} kbps\n> ✎ ${s.url_resolved}`).join('\n\n')}` }, { quoted: ctx.m });
    },
  },
  {
    name: 'artista', aliases: ['artist'], cat: 'descargas', usage: '<artista>', desc: 'Información de un artista (MusicBrainz y TheAudioDB)',
    run: async (ctx) => {
      const q = (ctx.text || '').trim();
      if (!q) throw usageErr('Escribe el nombre del artista.');
      const mb = await getJson(`https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(q)}&fmt=json&limit=1`, { headers: UA, timeout: 10000 }).catch(() => null);
      const ad = await getJson(`https://www.theaudiodb.com/api/v1/json/2/search.php?s=${encodeURIComponent(q)}`, { timeout: 10000 }).catch(() => null);
      const a = mb?.artists?.[0]; const d = ad?.artists?.[0];
      if (!a && !d) throw new CmdError(`No encontré al artista "${q}".`, 'ARTISTA');
      const bio = clip((d?.strBiographyEN || '').replace(/\s+/g, ' '), 500);
      const cap = `✦ *${a?.name || d?.strArtist}*\n> ✎ País: *${a?.country || d?.strCountry || '—'}*\n> ✎ Tipo: *${a?.type || d?.strArtistType || '—'}*\n> ✎ Inicio: *${a?.['life-span']?.begin || d?.intFormedYear || '—'}*${bio ? `\n\n${bio}` : ''}`;
      if (d?.strArtistThumb) await ctx.send({ image: { url: d.strArtistThumb }, caption: cap }, { quoted: ctx.m }).catch(() => ctx.send({ text: cap }, { quoted: ctx.m }));
      else await ctx.send({ text: cap }, { quoted: ctx.m });
    },
  },
];
