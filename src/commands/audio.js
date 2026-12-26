import fs from 'node:fs';
import { cfg } from '../config.js';
import { saveAudio, loadAudio } from '../lib/saved.js';
import { ffmpeg, tmpFile, rm, toWebp } from '../lib/media.js';
import { usageErr, CmdError } from '../lib/errors.js';

// Convierte cualquier audio/video a OGG opus de hasta 30 s
async function toOpus(buf) {
  const inp = tmpFile('bin'); const out = tmpFile('ogg');
  fs.writeFileSync(inp, buf);
  try {
    await ffmpeg(['-i', inp, '-t', '30', '-vn', '-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', '-ac', '1', out]);
    return fs.readFileSync(out);
  } finally { rm(inp, out); }
}

export default [
  {
    name: 'tomp3', aliases: ['mp3', 'toaudio'], cat: 'utils', usage: '(responde a un video o audio)', desc: 'Convierte un video o audio a MP3',
    run: async (ctx) => {
      const media = ctx.media(['video', 'audio', 'document', 'sticker']);
      if (!media) throw usageErr('Responde a cualquier audio, nota de voz, video o archivo de audio.');
      const inp = tmpFile('bin'); const out = tmpFile('mp3');
      fs.writeFileSync(inp, await media.download());
      try {
        await ffmpeg(['-i', inp, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-t', '1200', out]);
        const mp3 = fs.readFileSync(out);
        if (!mp3.length) throw new CmdError('No encontré sonido en ese archivo.', 'MP3');
        await ctx.send({ audio: mp3, mimetype: 'audio/mpeg', fileName: 'audio.mp3' }, { quoted: ctx.m });
      } finally { rm(inp, out); }
    },
  },
  {
    name: 's3', aliases: ['saveaudio', 'guardaraudio', 'setaudio'], cat: 'stickers', usage: '(responde a video, audio o sticker)', desc: 'Guarda el sonido para ponerlo con .sa',
    run: async (ctx) => {
      const media = ctx.media(['video', 'audio', 'document', 'sticker']);
      if (!media) throw usageErr('Responde a cualquier audio, nota de voz, video o archivo de audio.');
      const buf = await media.download();
      let opus;
      if (media.kind === 'sticker') {
        // los stickers no traen sonido propio: se recupera el que el bot guardó al crearlo (.ss / .sa)
        const { createRequire } = await import('node:module');
        const SS = createRequire(import.meta.url)('../lib/soundsticker.cjs');
        opus = SS.recallAudio(buf);
        if (!opus?.length) throw new CmdError('Ese sticker no tiene sonido guardado. Solo puedo sacar el audio de stickers creados con .ss o .sa.', 'AUDIO');
      } else {
        opus = await toOpus(buf);
      }
      if (!opus?.length) throw new CmdError('No encontré sonido en ese archivo.', 'AUDIO');
      saveAudio(ctx.uid, opus);
      await ctx.card({ title: 'Audio guardado', body: 'Audio guardado. Ahora responde a un sticker o imagen con .sa', rows: [['Duración', 'hasta 30 s']] });
    },
  },
  {
    name: 'sa', aliases: ['stickeraudio', 'saud', 'setstickeraudio'], cat: 'stickers', usage: '(responde a cualquier sticker, imagen o video)', desc: 'Pone el audio guardado con .s3 en cualquier sticker',
    run: async (ctx) => {
      const opus = loadAudio(ctx.uid);
      if (!opus) throw new CmdError('No tienes audio guardado. Primero responde a un video o audio con .s3', 'AUDIO');
      const media = ctx.media(['sticker', 'image', 'video']);
      if (!media) throw usageErr('Responde a un sticker, imagen o video.');
      const buf = await media.download();
      const { buildAnimated, sendSoundSticker, isAnimatedWebp, staticToAnim, probeSec } = await import('../lib/ssaudio.js');
      const sec = Math.min(30, await probeSec(opus).catch(() => 10));
      let webp;
      if (media.kind === 'video') {
        webp = await buildAnimated(buf, Math.min(30, media.seconds || 30)).catch(() => null) || await toWebp(buf, { animated: true, pack: cfg.brand, author: cfg.ownerName, seconds: 10 });
      } else if (media.kind === 'sticker' && isAnimatedWebp(buf)) {
        webp = buf;
      } else {
        // sticker o imagen estática: se convierte en una animación de 10 s para que lleve audio
        webp = await staticToAnim(buf, media.kind === 'sticker' ? 'webp' : 'jpg', 10);
      }
      try {
        await sendSoundSticker(ctx.sock, ctx.chat, webp, opus, ctx.m, sec);
      } catch (e) {
        // si no se pudo mezclar el audio, se manda el sticker sin sonido y se avisa
        const { sendPlainSticker } = await import('../lib/soundsticker.cjs').catch(() => ({}));
        if (sendPlainSticker) await sendPlainSticker(ctx.sock, ctx.chat, webp, ctx.m).catch(() => {});
        else await ctx.send({ sticker: webp }, { quoted: ctx.m });
        await ctx.send({ text: 'El audio no se pudo poner en este sticker. Lo mandé sin sonido.' }, { quoted: ctx.m });
      }
    },
  },
];
