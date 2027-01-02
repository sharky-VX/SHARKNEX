import { authorOf } from '../lib/stickerauthor.js';
import { bratImage } from '../lib/brat.js';
import { toWebp, webpToPng, withExif } from '../lib/media.js';
import { usageErr, CmdError } from '../lib/errors.js';
import fs from 'node:fs';
import { cfg } from '../config.js';

const clipPack = (q) => String(q).slice(0, 24);
// Siempre la misma descripción: 𓆩 𝗦𝗛𝗔𝗥𝗞𝗡𝗘𝗫𝕏 𓆪 ° @usuario (lo que se escriba después de .s no cambia nada)
const meta = (ctx) => ({ pack: 'SHARKNEX', author: authorOf(ctx.pushName) });

import { imageSearch } from '../lib/imgsearch.js';

export default [
  {
    name: 'brat', aliases: ['bratsticker'], cat: 'stickers', usage: '<texto> (o responde a un texto)', desc: 'Sticker de texto estilo brat',
    run: async (ctx) => {
      const t = ctx.text || ctx.quoted?.text;
      if (!t) throw usageErr('Escribe el texto. Ej: .brat hola a todos');
      const png = await bratImage(t);
      const webp = await toWebp(png, { animated: false, pack: 'SHARKNEX', author: authorOf(ctx.pushName) });
      await ctx.send({ sticker: webp }, { quoted: ctx.m });
    },
  },
  {
    name: 'spack', aliases: ['paquete', 'stickerpack'], cat: 'stickers', usage: '<tema>', desc: 'Manda un paquete de stickers del tema que pidas (hasta 10)',
    run: async (ctx) => {
      const q = (ctx.text || '').trim();
      if (!q) throw usageErr('Escribe el tema. Ej: .spack gatos');
      const imgs = await imageSearch(q, 10);
      const author = authorOf(ctx.pushName);
      // se convierten todas a la vez y se mandan en orden
      const webps = await Promise.all(imgs.map((i) => toWebp(i.buf, { animated: false, pack: clipPack(q), author }).catch(() => null)));
      const ok = webps.filter(Boolean);
      if (!ok.length) throw new CmdError('No pude preparar stickers de ese tema.', 'SPACK');
      await ctx.card({ title: 'Paquete', rows: [['Tema', clipPack(q)], ['Stickers', ok.length]], foot: false }).catch(() => {});
      for (const w of ok) await ctx.send({ sticker: w }, { quoted: ctx.m });
    },
  },
  {
    name: 'ss', aliases: ['stickersound', 'stickeraudio', 'ssaudio', 'stickerconaudio'], cat: 'stickers', usage: '(responde a un video) o <enlace de TikTok>', desc: 'Sticker animado cuadrado con audio (máx. 30 s)',
    run: async (ctx) => {
      const { buildAnimated, buildOpus, probeSec, sendSoundSticker } = await import('../lib/ssaudio.js');
      const { ytdlp, rm } = await import('../lib/media.js');
      const link = (ctx.text || '').match(/https?:\/\/\S+/)?.[0];
      let buf; let file;
      if (link && /tiktok\.com|vt\.tiktok/i.test(link)) {
        const { ttPhotos } = await import('../lib/ttphotos.js');
        const { isAnimatedWebp } = await import('../lib/ssaudio.js');
        const { images, music } = await ttPhotos(link);
        if (images.length) {
          const { pack, author } = meta(ctx);
          const { getBuf } = await import('../lib/http.js');
          const SSA = await import('../lib/ssaudio.js');
          // imágenes y audio a la vez: la música de la publicación va en cada sticker
          const [bufs, musicBuf] = await Promise.all([
            Promise.all(images.slice(0, 5).map((x) => getBuf(x, { timeout: 12000 }).catch(() => null))).then((a) => a.filter((b) => b && b.length > 500)),
            music ? getBuf(music, { timeout: 20000 }).catch(() => null) : Promise.resolve(null),
          ]);
          if (!bufs.length) throw new CmdError('No pude descargar las imágenes de ese TikTok.', 'SS');
          let opus = null; let sec = 10;
          if (musicBuf && musicBuf.length > 500) {
            sec = Math.min(30, await SSA.probeSec(musicBuf).catch(() => 10));
            opus = await SSA.buildOpus(musicBuf, sec).catch(() => null);
          }
          // todas las imágenes se preparan a la vez y se mandan en orden
          const prepared = await Promise.all(bufs.map(async (b) => {
            if (opus) {
              const w = SSA.isAnimatedWebp(b) ? await SSA.buildAnimated(b, sec).catch(() => null) : await SSA.imageToAnimFit(b, 'jpg', sec).catch(() => null);
              if (w) return { sound: true, w };
            }
            return { sound: false, w: await toWebp(b, { animated: SSA.isAnimatedWebp(b), pack, author, seconds: 6 }) };
          }));
          for (const p of prepared) {
            if (p.sound) await SSA.sendSoundSticker(ctx.sock, ctx.chat, p.w, opus, ctx.m, sec);
            else await ctx.send({ sticker: p.w }, { quoted: ctx.m });
          }
          return;
        } // TikTok: primero se baja el video directo (rápido); si no responde, yt-dlp
        const { getJson, getBuf } = await import('../lib/http.js');
        // tikwm y yt-dlp a la vez: gana el primero que responda con el video
        const fromTikwm = (async () => {
          const tk = await getJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(link)}&hd=0`, { timeout: 8000 });
          const play = tk?.data?.play || tk?.data?.hdplay;
          if (!play) throw new Error('sin video en tikwm');
          const b = await getBuf(play.startsWith('/') ? `https://www.tikwm.com${play}` : play, { timeout: 20000 });
          if (!b || b.length < 1000) throw new Error('video vacío');
          return b;
        })();
        const fromYt = (async () => {
          const f = (await ytdlp(link, 'video')).file;
          try { return fs.readFileSync(f); } finally { fs.rmSync(f, { force: true }); }
        })();
        buf = await Promise.any([fromTikwm, fromYt]);
      }
      else {
        const media = ctx.media(['video']);
        if (!media) throw usageErr('Responde a un video (máx. 30 s) o pega un enlace de TikTok.');
        buf = await media.download();
      }
      try {
        const max = Math.min(30, await probeSec(buf).catch(() => 30));
        const { pack, author } = meta(ctx);
        // Animación y audio se codifican al mismo tiempo para ahorrar tiempo
        const [webpFirst, opusFirst] = await Promise.all([
          buildAnimated(buf, max).catch(() => null),
          buildOpus(buf, max).catch(() => null),
        ]);
        // calidad alta: se manda la duración completa aunque pese más de 1 MB
        let webp = webpFirst;
        let sec = max;
        if (!webp) {
          // pesa más de 1 MB: se acorta la duración hasta que quepa
          for (const t of []) { // no se acorta el sticker: siempre la duración completa
            if (t >= max) continue;
            const w = await buildAnimated(buf, t).catch(() => null);
            if (w && w.length <= 1000 * 1024) { webp = w; sec = t; break; }
          }
          if (!webp) { sec = 3; webp = await toWebp(buf, { animated: true, pack, author, seconds: sec }); }
        }
        const opus = sec === max ? opusFirst : await buildOpus(buf, sec).catch(() => null);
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
      if (media.kind === 'sticker') {
        // al cambiar la descripción, el sticker conserva su sonido si el bot lo tiene guardado
        const { createRequire } = await import('node:module');
        const SS = createRequire(import.meta.url)('../lib/soundsticker.cjs');
        const out = await withExif(buf, pack, author);
        const opus = SS.recallAudio(buf);
        if (opus?.length) {
          const { probeSec, sendSoundSticker } = await import('../lib/ssaudio.js');
          const sec = Math.min(30, await probeSec(opus).catch(() => 10));
          SS.rememberAudio(out, opus);
          await sendSoundSticker(ctx.sock, ctx.chat, out, opus, ctx.m, sec);
          return;
        }
        await ctx.send({ sticker: out }, { quoted: ctx.m });
        return;
      }
      const webp = await toWebp(buf, { animated: media.kind === 'video', pack, author });
      await ctx.send({ sticker: webp }, { quoted: ctx.m });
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
];
