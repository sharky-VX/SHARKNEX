import { getJson, getBuf } from '../lib/http.js';
import { num } from '../lib/msg.js';

// Reacciones de anime: GIF + mensaje con menciones
const isPhone = (x) => /^\d{8,13}$/.test(String(x || ''));
const mentionJid = (x) => `${x}@${isPhone(x) ? 's.whatsapp.net' : 'lid'}`;
const tagOf = (x, name) => (isPhone(x) ? `@${x}` : `@${name || 'usuario'}`);

// [comando, alias, frase con objetivo, frase sin objetivo, emoticón, endpoint en nekos.best, endpoint en waifu.pics]
const ACCIONES = [
  ['hug', ['abrazar', 'abrazo'], 'abraza con fuerza a', 'se abraza solo', '(つ≧▽≦)つ', 'hug', 'hug'],
  ['kiss', ['beso', 'besar'], 'le da un beso a', 'manda un beso al aire', '(*´▽`*)', 'kiss', 'kiss'],
  ['pat', ['acariciar', 'cariño'], 'acaricia la cabeza de', 'se acaricia la cabeza', '(•‿•)', 'pat', 'pat'],
  ['slap', ['bofetada', 'cachetada'], 'le da una bofetada a', 'se da una bofetada', '(╬ಠ益ಠ)', 'slap', 'slap'],
  ['cry', ['llorar'], 'llora por', 'llora', '(T_T)', 'cry', 'cry'],
  ['dance', ['bailar', 'baile'], 'baila con', 'baila solo', 'ヽ(⌐■_■)ノ♪', 'dance', 'dance'],
  ['blush', ['sonrojo', 'sonrojarse'], 'se sonroja por', 'se sonroja', '(//▽//)', 'blush', 'blush'],
  ['smile', ['sonreir', 'sonrisa'], 'le sonríe a', 'sonríe', '(^_^)', 'smile', 'smile'],
  ['wave', ['saludar', 'saludo'], 'saluda a', 'saluda al aire', '(^o^)/', 'wave', 'wave'],
  ['poke', ['picar', 'pica'], 'le pica a', 'se pica', '(・ω・)', 'poke', 'poke'],
  ['bite', ['morder', 'muerde'], 'muerde a', 'se muerde', '(⊃｡•́‿•̀｡)⊃', 'bite', 'bite'],
  ['cuddle', ['acurrucar', 'acurruca'], 'se acurruca con', 'se acurruca', '(っ˘ω˘ς)', 'cuddle', 'cuddle'],
  ['happy', ['feliz'], 'está feliz con', 'está feliz', '(^▽^)', 'happy', 'happy'],
  ['laugh', ['reir', 'risa'], 'se ríe de', 'se ríe', '(≧▽≦)', 'laugh', 'laugh'],
  ['wink', ['guinar', 'guiño'], 'le guiña el ojo a', 'guiña el ojo', '(^_-)', 'wink', 'wink'],
  ['smug', ['presumir'], 'se presume ante', 'se presume', '(¬‿¬)', 'smug', 'smug'],
  ['handhold', ['tomarmano', 'mano'], 'toma de la mano a', 'se toma la mano', '(っ´▽｀)っ', 'handhold', 'handhold'],
  ['highfive', ['chocar', 'choca'], 'choca los cinco con', 'choca los cinco', '(ﾉ°ο°)ﾉ', 'highfive', 'highfive'],
];

async function gifUrl(ep, alt) {
  const a = await getJson(`https://nekos.best/api/v2/${ep}`, { timeout: 8000 }).catch(() => null);
  if (a?.results?.[0]?.url) return a.results[0].url;
  const b = await getJson(`https://api.waifu.pics/sfw/${alt}`, { timeout: 8000 }).catch(() => null);
  return b?.url || null;
}

export default ACCIONES.map(([name, aliases, withTarget, alone, emo, ep, alt]) => ({
  name, aliases, cat: 'anime', usage: '[@usuario]', desc: `${withTarget} (GIF de anime)`,
  run: async (ctx) => {
    const t = ctx.target();
    const me = ctx.uid;
    const meTag = tagOf(me, ctx.pushName);
    const text = t
      ? `${meTag} ${withTarget} ${tagOf(num(t), null)} ${emo}`
      : `${meTag} ${alone} ${emo}`;
    const mentions = [mentionJid(me), ...(t ? [mentionJid(num(t))] : [])];
    const url = await gifUrl(ep, alt);
    if (!url) return ctx.send({ text }, { quoted: ctx.m, mentions }).catch(() => {});
    const buf = await getBuf(url, { timeout: 15000 }).catch(() => null);
    if (!buf || buf.length < 500) return ctx.send({ text }, { quoted: ctx.m, mentions }).catch(() => {});
    await ctx.send({ video: buf, gifPlayback: true, caption: text, mentions }, { quoted: ctx.m });
  },
}));
