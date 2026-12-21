// Stickers de Ellen: GIFs de reacción de APIs públicas (sin claves), convertidos a sticker
import { getJson, getBuf } from './http.js';
import { toWebp } from './media.js';
import { frames } from './ellenmedia.js';
import { gemini } from './gemini.js';
import { cfg } from '../config.js';

const WAIFU = ['happy', 'smile', 'wave', 'dance', 'wink', 'poke', 'cringe', 'bonk', 'blush', 'smug', 'laugh'];
const NEKOS = ['happy', 'smile', 'wave', 'dance', 'wink', 'poke', 'blush', 'smug', 'laugh', 'bonk', 'pat', 'cry'];

// palabras que piden un tipo de sticker
const MOODS = [
  [/feliz|contento|alegr|yay|celebr/i, 'happy'], [/risa|jaja|lol|gracioso|chiste/i, 'laugh'], [/hola|saluda|buenas|wave/i, 'wave'],
  [/baile|bailar|dance/i, 'dance'], [/guiño|guiñ|wink/i, 'wink'], [/sonroj|pena|vergüenza|blush/i, 'blush'],
  [/presum|orgull|smug/i, 'smug'], [/triste|llor|cry/i, 'cry'], [/enoj|molest|furia|cringe/i, 'cringe'], [/abraz|hug|pat|caric/i, 'pat'],
];
export const wantsSticker = (t = '') => /\bsticker|stiker|sticker de|mánd.{0,12}sticker|manda.{0,12}sticker|envía.{0,12}sticker/i.test(t);
export const moodOf = (t = '') => (MOODS.find(([re]) => re.test(t))?.[1]) || null;

async function fromWaifu(cat) {
  const j = await getJson(`https://api.waifu.pics/sfw/${cat}`, { timeout: 8000 }).catch(() => null);
  return j?.url || null;
}
async function fromNekos(cat) {
  const j = await getJson(`https://nekos.best/api/v2/${cat}`, { timeout: 8000 }).catch(() => null);
  return j?.results?.[0]?.url || null;
}

// Devuelve un sticker listo (webp) según el ánimo pedido, o uno al azar
export async function ellenSticker({ text = '', pack = 'SHARKNEX', author = 'SHARKNEX' } = {}) {
  const mood = moodOf(text);
  const cat = mood || WAIFU[Math.floor(Math.random() * WAIFU.length)];
  const pool = [...new Set([cat, ...WAIFU, ...NEKOS])];
  // primero la categoría pedida, luego otras si no hay resultado
  for (const c of pool.slice(0, 8)) {
    const url = (await fromWaifu(c)) || (await fromNekos(c));
    if (!url) continue;
    const buf = await getBuf(url, { timeout: 15000 }).catch(() => null);
    if (!buf || buf.length < 500) continue;
    // Ellen revisa el sticker antes de enviarlo
    const cuadros = await frames(buf, 'gif', 3);
    if (cuadros.length) {
      const veredicto = await gemini({ system: 'Eres un filtro de stickers.', images: cuadros, text: 'Describe en una frase qué muestra este sticker. Después, en otra línea, escribe APROBADO si es apropiado para un grupo de WhatsApp, o RECHAZADO si tiene contenido sexual, violencia gráfica o algo ofensivo.', key: cfg.geminiKey, maxTokens: 80, models: ['gemini-flash-lite-latest'] }).catch(() => '');
      if (!/APROBADO/i.test(veredicto) || /RECHAZADO/i.test(veredicto)) continue;
    }
    const animated = /\.gif(\?|$)/i.test(url) || /\.webp(\?|$)/i.test(url);
    return await toWebp(buf, { animated, pack, author, seconds: 6 });
  }
  return null;
}
