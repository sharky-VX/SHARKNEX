// Deezer: busca la canción y manda la ficha con portada + el fragmento público de 30 s.
// La canción completa no se puede descargar desde Deezer (protegida por licencia).
import { getJson, getBuf } from '../lib/http.js';

export default [
  {
    name: 'deezer', aliases: ['dz'], cat: 'descargas', usage: '<canción o artista>', desc: 'Busca en Deezer: ficha con portada y fragmento de 30 s',
    run: async (ctx) => {
      if (!ctx.text) throw new Error('Escribe qué buscar. Ej: .deezer Shakira');
      const r = await getJson(`https://api.deezer.com/search?q=${encodeURIComponent(ctx.text)}&limit=1`, { timeout: 8000 }).catch(() => null);
      const t = r?.data?.[0];
      if (!t) throw new Error('No encontré esa canción en Deezer.');
      const min = Math.floor(t.duration / 60), sec = String(t.duration % 60).padStart(2, '0');
      const caption = [
        '✦ *DEEZER* ✦', '',
        `❀ *Canción:* ${t.title}`,
        `❀ *Artista:* ${t.artist?.name || '—'}`,
        `❀ *Álbum:* ${t.album?.title || '—'}`,
        `❀ *Duración:* ${min}:${sec}`,
        `❀ *Enlace:* ${t.link}`,
      ].join('\n');
      const cover = t.album?.cover_big ? await getBuf(t.album.cover_big, { timeout: 6000 }).catch(() => null) : null;
      const card = cover && cover.length > 500
        ? await ctx.send({ image: cover, caption }, { quoted: ctx.m })
        : await ctx.send({ text: caption }, { quoted: ctx.m });
      // el fragmento de Deezer es MP3: se descarga y se manda con su tipo real
      const prev = t.preview ? await getBuf(t.preview, { timeout: 15000 }).catch(() => null) : null;
      if (prev && prev.length > 500) await ctx.send({ audio: prev, mimetype: 'audio/mpeg', fileName: `${t.title}.mp3` }, { quoted: card || ctx.m });
    },
  },
];
