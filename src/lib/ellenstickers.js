import { db } from './db.js';
// Stickers de Ellen: deben combinar con lo que ella acaba de decir
import { getJson, getBuf } from './http.js';
import { toWebp } from './media.js';
import { frames } from './ellenmedia.js';
import { gemini } from './gemini.js';
import { cfg } from '../config.js';

// Categorías permitidas (sin besos ni abrazos románticos: solo reacciones)
const CATS = ['happy', 'smile', 'wave', 'dance', 'wink', 'poke', 'cringe', 'bonk', 'blush', 'smug', 'laugh', 'cry', 'pat'];
const SERIOUS = ['cringe', 'smug', 'bonk', 'poke', 'smile'];

export const wantsSticker = (t = '') => /\bsticker|stiker|sticker de|mánd.{0,12}sticker|manda.{0,12}sticker|envía.{0,12}sticker/i.test(t);

async function fromWaifu(cat) {
  const j = await getJson(`https://api.waifu.pics/sfw/${cat}`, { timeout: 8000 }).catch(() => null);
  return j?.url || null;
}
async function fromNekos(cat) {
  const j = await getJson(`https://nekos.best/api/v2/${cat}`, { timeout: 8000 }).catch(() => null);
  return j?.results?.[0]?.url || null;
}

// Elige la categoría que encaja con la respuesta de Ellen
async function pickCats(reply) {
  const serio = /\b(lo siento|error|importante|ayuda|precio|cuidado|no puedo|documento|regla)\b/i.test(reply);
  const pool = serio ? SERIOUS : CATS;
  const r = await gemini({ system: 'Eres un selector. Respondes solo con nombres de la lista.', text: `Lista: ${pool.join(', ')}.\nRespuesta de la bot: "${reply.slice(0, 300)}"\nElige hasta 3 categorías de la lista que combinen con el tono exacto de esa respuesta. Responde solo los nombres separados por coma.`, key: cfg.geminiKey, maxTokens: 30, models: ['gemini-flash-lite-latest'] }).catch(() => '');
  const picked = r.toLowerCase().split(/[,\s]+/).filter((c) => pool.includes(c));
  return picked.length ? picked : pool.slice(0, 3);
}

// Un sticker que combina con la respuesta (Ellen mira los cuadros y lo confirma)
// Stickers tsundere (molesta, sonrojada, arrogante): solo estas categorías
const TSUNDERE = ['blush', 'bonk', 'cringe', 'poke', 'smug'];
export async function tsundereSticker(reply = '', pack = 'SHARKNEX', author = 'SHARKNEX') {
  return ellenSticker({ reply, pack, author, cats: [...TSUNDERE].sort(() => Math.random() - 0.5) });
}

export async function ellenSticker({ reply = '', pack = 'SHARKNEX', author = 'SHARKNEX', cats: forced } = {}) {
  const cats = forced || await pickCats(reply);
  for (const c of cats) {
    const url = (await fromWaifu(c)) || (await fromNekos(c));
    if (!url) continue;
    const buf = await getBuf(url, { timeout: 15000 }).catch(() => null);
    if (!buf || buf.length < 500) continue;
    const cuadros = await frames(buf, 'gif', 3);
    if (cuadros.length) {
      const v = await gemini({ system: 'Eres un revisor de stickers.', images: cuadros, text: `La bot dice: "${reply.slice(0, 300)}"\n¿El sticker combina con ese mensaje (mismo tono y sentido)? Responde solo SI o NO, y si es NO, no añadas nada más.`, key: cfg.geminiKey, maxTokens: 5, models: ['gemini-flash-lite-latest'] }).catch(() => '');
      if (!/^\s*SI\b/i.test(v)) continue;
    }
    const animated = /\.gif(\?|$)/i.test(url) || /\.webp(\?|$)/i.test(url);
    return await toWebp(buf, { animated, pack, author, seconds: 6 });
  }
  return null;
}

// Estilos de sticker de Ellen: tsundere, reacciones frías o durmiendo
export const STK_SETS = { tsundere: ['blush', 'bonk', 'poke', 'smug'], frio: ['cringe', 'smug'], dormir: ['sleep', 'yawn'] };
export const pickSet = () => {
  const k = ['tsundere', 'frio', 'dormir'][Math.floor(Math.random() * 3)];
  return [...STK_SETS[k], ...STK_SETS.tsundere].sort(() => Math.random() - 0.5);
};
// Estado por persona y chat: 'on' (manda), 'off' (no manda), 'now' (le pidieron uno)
export const stickerState = (ctx, q = '') => {
  const flags = (db.meta.data.noStk ||= {});
  const k = `${ctx.chat}|${ctx.uid}`;
  if (/no (me )?(mandes?|mandar|envíes?|envies?|pongas?) (más )?stickers?|deja de (mandar|enviar|poner) stickers?|sin stickers?/i.test(q)) {
    flags[k] = true; db.meta.save(); return 'off';
  }
  if (/(mándame|mandame|manda|envía|envia|pásame|pasame|dame|quiero).{0,14}sticker/i.test(q)) {
    delete flags[k]; db.meta.save(); return 'now';
  }
  return flags[k] ? 'off' : 'on';
};
