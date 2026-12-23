// Waifus con foto y datos: AniList (principal). Si falla, waifu.pics / nekos.best.
import { getJson } from './http.js';

const Q = `query ($page:Int){ Page(page:$page, perPage:50){ characters(sort: FAVOURITES_DESC){
  id name{ full } image{ large } gender favourites description(asHtml:false)
  media(perPage:1, sort:POPULARITY_DESC){ nodes{ title{ romaji } } } } } }`;

const clean = (t = '') => String(t).replace(/__|~!|!~|\*\*|<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

export const rarityOf = (fav) => (fav >= 10000 ? 'Legendario' : fav >= 1500 ? 'Épico' : fav >= 200 ? 'Raro' : 'Común');
export const valueOf = (r) => ({ Común: 150, Raro: 800, Épico: 4000, Legendario: 15000 }[r]);

async function anilist() {
  const page = 1 + Math.floor(Math.random() * 60);
  const r = await fetch('https://graphql.anilist.co', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ query: Q, variables: { page } }), signal: AbortSignal.timeout(8000),
  }).then((x) => x.json()).catch(() => null);
  const list = (r?.data?.Page?.characters || []).filter((c) => c.image?.large);
  if (!list.length) return null;
  const c = list[Math.floor(Math.random() * list.length)];
  const fav = c.favourites || 0; const rarity = rarityOf(fav);
  return {
    id: `al${c.id}`, name: c.name?.full || 'Sin nombre', img: c.image.large, fav, rarity,
    value: Math.round(valueOf(rarity) * (0.9 + Math.random() * 0.3)),
    anime: c.media?.nodes?.[0]?.title?.romaji || '—', gender: c.gender || '—', desc: clean(c.description).slice(0, 220),
  };
}

async function fallback() {
  const j = await getJson('https://api.waifu.pics/sfw/waifu', { timeout: 6000 }).catch(() => null);
  if (!j?.url) return null;
  const id = `w${Date.now().toString(36)}${Math.floor(Math.random() * 999)}`;
  return { id, name: `Waifu #${id.slice(-4).toUpperCase()}`, img: j.url, fav: 0, rarity: 'Común', value: 150, anime: '—', gender: '—', desc: '' };
}

// Siempre devuelve una waifu (con foto si la fuente responde)
export async function randomWaifu() {
  return (await anilist()) || (await fallback()) || { id: `x${Date.now()}`, name: 'Waifu misteriosa', img: null, fav: 0, rarity: 'Común', value: 150, anime: '—', gender: '—', desc: '' };
}
