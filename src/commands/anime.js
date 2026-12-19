import { getJson } from '../lib/http.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { clip } from '../lib/fmt.js';

const J = 'https://api.jikan.moe/v4';
const find = async (type, q) => {
  const j = await getJson(`${J}/${type}?q=${encodeURIComponent(q)}&limit=1${type === 'characters' ? '' : '&sfw=true'}`).catch(() => null);
  const d = j?.data?.[0];
  if (!d) throw new CmdError('No encontré resultados.', 'ANIME');
  return d;
};
const img = (d) => ({ url: d.images?.jpg?.large_image_url || d.images?.jpg?.image_url });

async function media(ctx, type) {
  if (!ctx.text) throw usageErr('Escribe el nombre.');
  const d = await find(type, ctx.text);
  const rows = [['Título', d.title], ['Tipo', d.type || '—'], [type === 'anime' ? 'Episodios' : 'Capítulos', d.episodes ?? d.chapters ?? '?'], ['Estado', d.status || '—'], ['Puntaje', d.score ?? '—'], ['Género', (d.genres || []).map((g) => g.name).slice(0, 4).join(', ') || '—'], ['Enlace', d.url]];
  await ctx.card({ title: type === 'anime' ? 'Anime' : 'Manga', rows, body: d.synopsis ? clip(d.synopsis.replace(/\[Written.*\]/i, ''), 380) : undefined, image: img(d) });
}

export default [
  { name: 'anime', aliases: ['animeinfo'], cat: 'anime', usage: '<nombre>', desc: 'Ficha de un anime', run: (c) => media(c, 'anime') },
  { name: 'manga', aliases: ['mangainfo'], cat: 'anime', usage: '<nombre>', desc: 'Ficha de un manga', run: (c) => media(c, 'manga') },
  {
    name: 'personaje', aliases: ['character', 'pj'], cat: 'anime', usage: '<nombre>', desc: 'Ficha de un personaje',
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Escribe el nombre.');
      const d = await find('characters', ctx.text);
      await ctx.card({ title: 'Personaje', rows: [['Nombre', d.name], ['Kanji', d.name_kanji || '—'], ['Favoritos', d.favorites ?? 0], ['Enlace', d.url]], body: d.about ? clip(d.about.replace(/\n+/g, ' '), 320) : undefined, image: img(d) });
    },
  },
  {
    name: 'waifu', aliases: ['neko', 'animepic'], cat: 'anime', usage: '[waifu|neko|shinobu|megumin|smile|hug|pat|wave]', desc: 'Imagen anime al azar (apta para todos)',
    run: async (ctx) => {
      const ok = ['waifu', 'neko', 'shinobu', 'megumin', 'smile', 'hug', 'pat', 'wave', 'happy', 'wink'];
      const k = ok.includes((ctx.args[0] || '').toLowerCase()) ? ctx.args[0].toLowerCase() : ctx.name === 'neko' ? 'neko' : 'waifu';
      const j = await getJson(`https://api.waifu.pics/sfw/${k}`).catch(() => null);
      if (!j?.url) throw new CmdError('No llegó la imagen. Intenta otra vez.', 'ANIME');
      await ctx.card({ title: 'Waifu', rows: [['Categoría', k]], image: { url: j.url } });
    },
  },
  {
    name: 'topanime', aliases: ['topanimes'], cat: 'anime', usage: '', desc: 'Los 10 animes mejor puntuados',
    run: async (ctx) => {
      const j = await getJson(`${J}/top/anime?limit=10&sfw=true`).catch(() => null);
      if (!j?.data?.length) throw new CmdError('No pude traer el ranking ahora.', 'ANIME');
      await ctx.card({ title: 'Top anime', body: j.data.map((d, i) => `│ ✦ *${i + 1}.* ${d.title} ── ${d.score}`).join('\n') });
    },
  },
];
