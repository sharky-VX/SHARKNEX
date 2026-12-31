import fs from 'node:fs';
import { getJson, getBuf } from '../lib/http.js';
import { ffmpeg, tmpFile, rm } from '../lib/media.js';
import { num } from '../lib/msg.js';
import { db } from '../lib/db.js';

// [comando, verbo con persona, carita, categoría de nekos.best, texto si no hay a quién]
const R = [
  ['hug', 'abraza con fuerza a', '(つ≧▽≦)つ', 'hug', 'se abraza a sí mismo'],
  ['kiss', 'le da un beso a', '(｡♥‿♥｡)', 'kiss', 'se manda un beso'],
  ['pat', 'le acaricia la cabeza a', '(◕ᴗ◕✿)', 'pat', 'se acaricia la cabeza'],
  ['slap', 'le da una cachetada a', '(╬ Ò﹏Ó)', 'slap', 'se da una cachetada'],
  ['poke', 'le pica el costado a', '(｡•́︿•̀｡)', 'poke', 'se pica el costado'],
  ['cuddle', 'se acurruca con', '(っ˘ω˘ς)', 'cuddle', 'se acurruca'],
  ['bonk', 'le da un golpe a', '(╯°□°）╯', 'bonk', 'se golpea solo'],
  ['bite', 'muerde a', '(>ᴗ<)', 'bite', 'se muerde'],
  ['cry', 'llora por culpa de', '(T_T)', 'cry', 'llora'],
  ['dance', 'baila con', '♪(´▽｀)', 'dance', 'baila'],
  ['blush', 'se sonroja por', '(//▽//)', 'blush', 'se sonroja'],
  ['smile', 'le sonríe a', '(｡◕‿◕｡)', 'smile', 'sonríe'],
  ['wave', 'saluda a', '(ノ°ο°)ノ', 'wave', 'saluda'],
  ['wink', 'le guiña el ojo a', '(^_~)', 'wink', 'guiña el ojo'],
  ['tickle', 'le hace cosquillas a', '(≧◡≦)', 'tickle', 'se hace cosquillas'],
  ['yeet', 'lanza a', '(ノ°益°)ノ', 'yeet', 'se lanza'],
  ['nom', 'se come a', '(っ˘ڡ˘ς)', 'nom', 'se come algo'],
  ['smug', 'se presume ante', '(¬‿¬)', 'smug', 'se presume'],
  ['happy', 'está feliz con', '(^▽^)', 'happy', 'está feliz'],
  ['baka', 'le dice baka a', '(｡>﹏<｡)', 'baka', 'dice baka'],
  ['highfive', 'choca los cinco con', '(ﾉ^_^)ﾉ', 'highfive', 'choca los cinco'],
  ['pout', 'hace pucheros por', '(｡•́‸•̀｡)', 'pout', 'hace pucheros'],
  ['shrug', 'se encoge de hombros ante', '¯\\_(ツ)_/¯', 'shrug', 'se encoge de hombros'],
  ['sleep', 'se duerme con', '(-ω-)zzz', 'sleep', 'se duerme'],
  ['laugh', 'se ríe de', '(≧▽≦)', 'laugh', 'se ríe'],
  ['handhold', 'toma de la mano a', '(｡ᵔ◡ᵔ｡)', 'handhold', 'se toma de la mano'],
  ['lick', 'lame a', '(´∀｀)♡', 'lick', 'se lame los labios'],
  ['run', 'corre hacia', '(ﾉ°ο°)ﾉ', 'run', 'sale corriendo'],
  ['angry', 'se enoja con', '(╬ಠ益ಠ)', 'angry', 'se enoja'],
  ['think', 'piensa en', '(￢_￢)', 'think', 'piensa'],
  ['nope', 'rechaza a', '(＞﹏＜)', 'nope', 'dice que no'],
  ['peck', 'le da un besito a', '(˘⌣˘)♡', 'peck', 'se da un besito'],
  ['feed', 'le da de comer a', '(´∀｀)', 'feed', 'come algo'],
  ['facepalm', 'se da una palmada en la cara por', '(－‸ლ)', 'facepalm', 'se da una palmada en la cara'],
  ['stare', 'mira fijamente a', '(・_・)', 'stare', 'mira fijamente'],
  ['bored', 'se aburre con', '(－_－)', 'bored', 'se aburre'],
  ['thumbsup', 'le da el pulgar arriba a', '(b￣▽￣)b', 'thumbsup', 'da el pulgar arriba'],
  ['yawn', 'bosteza junto a', '(ᵕ—ᴗ—)', 'yawn', 'bosteza'],
  ['punch', 'le da un puñetazo a', '(ง •̀_•́)ง', 'punch', 'se da un puñetazo'],
  ['nod', 'asiente ante', '(^_^)/', 'nod', 'asiente'],
  ['shoot', 'le dispara a', '(⌐■_■)', 'shoot', 'dispara al aire'],
  ['handhold2', 'le agarra la mano a', '(っ´ω`)っ', 'handhold', 'se agarra la mano'],

  ['glomp', 'se lanza a abrazar a', '(≧∇≦)/', 'w:glomp', 'se lanza a abrazar'],
  ['cringe', 'se avergüenza por culpa de', '(⁄ ⁄>⁄ ▽ ⁄<⁄ ⁄)', 'w:cringe', 'se avergüenza'],
  ['bully', 'molesta a', '(¬_¬)', 'w:bully', 'molesta a todos'],
  ['awoo', 'aúlla de emoción por', '(ᵔᴥᵔ)', 'w:awoo', 'aúlla de emoción'],
  ['kill', 'lanza una mirada asesina a', '(ಠ_ಠ)', 'stare', 'lanza una mirada asesina'],
  ['morder', 'muerde a', '(>ᴗ<)', 'bite', 'muerde'],
  ['gritar', 'grita a', '(╬ Ò﹏Ó)', 'angry', 'grita'],
  ['celebrar', 'celebra con', '(ﾉ◕ヮ◕)ﾉ*:･ﾟ✧', 'happy', 'celebra'],
  ['cantar', 'canta para', '♪(´▽｀)', 'dance', 'canta'],
  ['chocar', 'choca los cinco con', '(ﾉ^_^)ﾉ', 'highfive', 'choca los cinco'],
  ['tomarse', 'se toma de la mano con', '(｡ᵔ◡ᵔ｡)', 'handhold', 'se toma de la mano'],
  ['pellizcar', 'pellizca a', '(｡•́︿•̀｡)', 'poke', 'pellizca'],
  ['empujar', 'empuja a', '(ง •̀_•́)ง', 'punch', 'empuja'],
  ['silbar', 'silba a', '(ᵔᴥᵔ)', 'wave', 'silba'],
  ['aplaudir', 'aplaude a', '(ﾉ^_^)ﾉ', 'happy', 'aplaude'],
  ['suspirar', 'suspira por', '(－_－)', 'sleep', 'suspira'],
  ['reverenciar', 'hace una reverencia a', '(^_^)/', 'nod', 'hace una reverencia'],
  ['esconderse', 'se esconde de', '(・_・)', 'stare', 'se esconde'],
  ['mecer', 'mece a', '(っ˘ω˘ς)', 'cuddle', 'mece'],
  ['tirar', 'tira a', '(ノ°益°)ノ', 'yeet', 'tira algo'],
  ['derribar', 'derriba a', '(ﾉಠ益ಠ)ﾉ', 'kick', 'derriba'],
  ['abrazar', 'abraza a', '(つ≧▽≦)つ', 'hug', 'abraza'],
  ['besar', 'besa a', '(｡♥‿♥｡)', 'kiss', 'besa'],
  ['cachetear', 'cachetea a', '(╬ Ò﹏Ó)', 'slap', 'cachetea'],
  ['acariciar', 'acaricia a', '(◕ᴗ◕✿)', 'pat', 'acaricia'],
  ['consolar', 'consuela a', '(T_T)', 'cry', 'consuela'],
  ['bailar', 'baila con', '♪(´▽｀)', 'dance', 'baila'],
  ['sonrojarse', 'se sonroja con', '(//▽//)', 'blush', 'se sonroja'],
  ['saludar', 'saluda a', '(ノ°ο°)ノ', 'wave', 'saluda'],
  ['guiñar', 'guiña el ojo a', '(^_~)', 'wink', 'guiña el ojo'],
  ['patear', 'patea a', '(ﾉಠ益ಠ)ﾉ', 'kick', 'patea'],
  ['reir', 'se ríe de', '(≧▽≦)', 'laugh', 'se ríe'],
  ['dormir', 'duerme junto a', '(-ω-)zzz', 'sleep', 'se duerme'],
  ['mirar', 'mira a', '(・_・)', 'stare', 'mira fijamente'],
  ['pensar', 'piensa en', '(￢_￢)', 'think', 'piensa'],
  ['enojarse', 'se enoja con', '(╬ಠ益ಠ)', 'angry', 'se enoja'],
  ['aburrirse', 'se aburre con', '(－_－)', 'bored', 'se aburre'],
  ['comer', 'come con', '(っ˘ڡ˘ς)', 'nom', 'come algo'],
  ['bostezar', 'bosteza junto a', '(ᵕ—ᴗ—)', 'yawn', 'bosteza'],
  ['asentir', 'asiente ante', '(^_^)/', 'nod', 'asiente'],
  ['sonreir', 'le sonríe a', '(｡◕‿◕｡)', 'smile', 'sonríe'],
  ['picar', 'pica a', '(｡•́︿•̀｡)', 'poke', 'pica a alguien'],
  ['molestar', 'molesta con cosquillas a', '(≧◡≦)', 'tickle', 'molesta'],
  ['alegrarse', 'está feliz con', '(^▽^)', 'happy', 'está feliz'],
  ['pegar', 'le pega a', '(╯°□°）╯', 'bonk', 'pega al aire'],
  ['llorar', 'llora por', '(T_T)', 'cry', 'llora'],
];

// GIF de nekos.best -> MP4 (para que WhatsApp lo reproduzca en bucle) + miniatura del primer cuadro
async function gifMp4(url) {
  const buf = await getBuf(url, { timeout: 20000 });
  const inp = tmpFile('gif'); const out = tmpFile('mp4'); const thumbF = tmpFile('jpg');
  fs.writeFileSync(inp, buf);
  try {
    await ffmpeg(['-y', '-i', inp, '-movflags', 'faststart', '-pix_fmt', 'yuv420p', '-profile:v', 'baseline', '-level', '3.0', '-r', '15', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-an', '-t', '8', out], { timeout: 60000 });
    // miniatura obligatoria: del GIF original; si falla, del MP4 convertido
    await ffmpeg(['-y', '-i', inp, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '5', thumbF], { timeout: 20000 })
      .catch(() => ffmpeg(['-y', '-i', out, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '5', thumbF], { timeout: 20000 }).catch(() => {}));
    // si no se pudo sacar un cuadro, se usa una miniatura de color (nunca se manda gris)
    if (!fs.existsSync(thumbF)) await ffmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=0x5b4a7a:s=320x240', '-frames:v', '1', '-q:v', '5', thumbF], { timeout: 20000 }).catch(() => {});
    const thumb = fs.existsSync(thumbF) ? fs.readFileSync(thumbF) : null;
    return { mp4: fs.readFileSync(out), thumb };
  } finally { rm(inp, out, thumbF); }
}

export default R.map(([name, verb, face, cat, solo]) => ({
  name, cat: 'anime', usage: '[@usuario]', desc: `${verb} alguien (con GIF)`,
  run: async (ctx) => {
    const actor = ctx.sender;
    // solo etiqueta si la mención es real (elegida de los contactos) o si se responde a un mensaje
    const mj = ctx.target?.();
    const real = typeof mj === 'string' && /@(s\.whatsapp\.net|lid)$/.test(mj) ? mj : null;
    const t = real || ctx.quoted?.sender || null;
    const target = t && t !== actor ? t : null;
    const who = (j) => `@${num(j)}`;
    const nombre = (j) => {
      if (!j) return 'alguien';
      if (ctx.quoted?.sender === j && ctx.quoted?.pushName) return ctx.quoted.pushName;
      const ids = [num(j), db.meta.data.alias?.[num(j)]].filter(Boolean);
      for (const id of ids) {
        const n = db.profiles.data.list[id]?.name || db.eco.data.users[id]?.name;
        if (n) return n;
        for (const g of Object.values(db.chats.data.groups)) { const mm = g.members?.[id]; if (mm) return mm; }
      }
      return 'alguien';
    };
    const yo = ctx.pushName || nombre(actor);
    const body = `${target ? `*${yo}* ${verb} *${nombre(target)}*` : `*${yo}* ${solo}`}\n${face}`;
    const mentions = [];
    const gif = cat.startsWith('w:')
      ? await getJson(`https://api.waifu.pics/sfw/${cat.slice(2)}`, { timeout: 8000 }).then((j) => j.url).catch(() => null)
      : await getJson(`https://nekos.best/api/v2/${cat}`, { timeout: 8000 }).then((j) => j.results?.[0]?.url).catch(() => null);
    // GIF de reacción como GIF (video en bucle) con miniatura, y el texto debajo
    const conv = gif ? await gifMp4(gif).catch(() => null) : null;
    if (conv?.mp4) return ctx.send({ video: conv.mp4, gifPlayback: true, mimetype: 'video/mp4', jpegThumbnail: conv.thumb || undefined, caption: body, mentions }, { quoted: ctx.m });
    return ctx.send({ text: body, mentions }, { quoted: ctx.m });
    return ctx.send({ text: body, mentions }, { quoted: ctx.m });
  },
}));
