import { toWebp, webpToPng, withExif } from '../lib/media.js';
import { usageErr, CmdError } from '../lib/errors.js';
import fs from 'node:fs';
import { cfg } from '../config.js';

const meta = (ctx) => {
  const [a, b] = (ctx.text || '').split('|').map((s) => s.trim());
  return { pack: a || 'SHARKNEX', author: b || `SHARKNEX ° ${ctx.pushName || ctx.uid}` };
};

export default [
  {
    name: 'ss', aliases: ['stickersound', 'stickeraudio', 'ssaudio', 'stickerconaudio'], cat: 'stickers', usage: '(responde a un video) o <enlace de TikTok>', desc: 'Sticker animado cuadrado con audio (máx. 30 s)',
    run: async (ctx) => {
      const { buildAnimated, buildOpus, probeSec, sendSoundSticker } = await import('../lib/ssaudio.js');
      const { ytdlp, rm } = await import('../lib/media.js');
      const link = (ctx.text || '').match(/https?:\/\/\S+/)?.[0];
      let buf; let file;
      if (link && /tiktok\.com|vt\.tiktok/i.test(link)) { file = (await ytdlp(link, 'video')).file; buf = fs.readFileSync(file); }
      else {
        const media = ctx.media(['video']);
        if (!media) throw usageErr('Responde a un video (máx. 30 s) o pega un enlace de TikTok.');
        buf = await media.download();
      }
      try {
        const sec = Math.min(30, await probeSec(buf));
        const { pack, author } = meta(ctx);
        let webp;
        try { webp = await buildAnimated(buf, sec); } catch { webp = await toWebp(buf, { animated: true, pack, author, seconds: Math.min(sec, 10) }); }
        // WhatsApp no guarda stickers de más de ~1 MB: si no cabe, se manda como video con la misma descripción
        if (webp.length > 1000 * 1024) {
          return ctx.send({ video: buf, mimetype: 'video/mp4', caption: `${author}` }, { quoted: ctx.m });
        }
        const opus = await buildOpus(buf, sec).catch(() => null);
        if (!opus) return ctx.send({ sticker: webp }, { quoted: ctx.m });
        await sendSoundSticker(ctx.sock, ctx.chat, webp, opus, ctx.m, sec);
      } finally { if (file) rm(file); }
    },
  },
  {
    name: 'sticker', aliases: ['s', 'stiker', 'stk'], prefixOnly: ['s'], cat: 'stickers', usage: '[paquete|autor] (con imagen o video)', desc: 'Convierte imagen, video o gif en sticker',
    run: async (ctx) => {
      const media = ctx.media(['image', 'video', 'sticker']);
      if (!media) throw usageErr('Envía una imagen o video con el comando, o responde a uno.');
      if (media.kind === 'video' && media.seconds > 20) throw new CmdError('El video debe durar menos de 20 segundos.');
      const { pack, author } = meta(ctx);
      const buf = await media.download();
      const webp = media.kind === 'sticker' ? await withExif(buf, pack, author) : await toWebp(buf, { animated: media.kind === 'video', pack, author });
      await ctx.send({ sticker: webp });
    },
  },
  {
    name: 'toimg', aliases: ['img', 'stickerimg'], cat: 'stickers', usage: '(responde a un sticker)', desc: 'Convierte un sticker en imagen',
    run: async (ctx) => {
      const media = ctx.media(['sticker']);
      if (!media) throw usageErr('Responde a un sticker.');
      if (media.animated) throw new CmdError('Los stickers animados todavía no se pueden pasar a imagen.');
      const png = await webpToPng(await media.download());
      await ctx.card({ title: 'Sticker a imagen', rows: [['Formato', 'PNG']], image: png });
    },
  },
  {
    name: 'take', aliases: ['robar', 'wm'], cat: 'stickers', usage: '<paquete|autor> (responde a un sticker)', desc: 'Cambia el paquete y autor de un sticker',
    run: async (ctx) => {
      const media = ctx.media(['sticker']);
      if (!media) throw usageErr('Responde a un sticker.');
      const { pack, author } = meta(ctx);
      await ctx.send({ sticker: await withExif(await media.download(), pack, author) });
    },
  },
];
