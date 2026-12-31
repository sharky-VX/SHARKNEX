import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { gemini, geminiAny } from '../lib/gemini.js';
import { cfg } from '../config.js';
import { num } from '../lib/msg.js';
import { waFormat } from '../lib/fmt.js';
import { identityCtx } from './ia.js';

const SYSTEM = `Eres Gemini, un asistente de IA general, inteligente y actualizado a 2026. Sabes de todo y respondes en el idioma de quien pregunta.
Hablas normal, como una persona clara y directa. No menciones comandos del bot salvo que te los pidan o que la persona no sepa usar el bot; en ese caso explica el comando que necesita.
Puedes ver imágenes, escuchar audios y música, leer PDF y documentos, y listar el contenido de archivos ZIP. Si te mandan un archivo, descríbelo o úsalo para responder.
Responde en formato WhatsApp: *negrita* y sin encabezados con #.`;

const zipList = (buf) => new Promise((resolve) => {
  const f = path.join(os.tmpdir(), `gz-${Date.now()}.zip`);
  fs.writeFileSync(f, buf);
  execFile('unzip', ['-l', f], { timeout: 15000 }, (err, out) => { fs.rmSync(f, { force: true }); resolve(err ? null : out.slice(0, 3000)); });
});

export default [
  {
    name: 'gemini', aliases: ['ia', 'ai'], cat: 'ia', usage: '<pregunta> (o con una imagen, audio, PDF o ZIP)', desc: 'Asistente Gemini: sabe de todo y ve imágenes, audios y archivos',
    run: async (ctx) => {
      const q = (ctx.text || ctx.quoted?.text || '').trim();
      const media = ctx.media(['image', 'audio', 'video', 'sticker', 'document']);
      let image; let extra = '';
      if (media) {
        const buf = await media.download();
        const mime = (media.mime || '').split(';')[0];
        if (media.kind === 'document' && /zip/i.test(mime)) {
          const list = await zipList(buf);
          extra = list ? `\nContenido del ZIP:\n${list}` : '\n(No pude leer el ZIP.)';
        } else if (media.kind === 'document' && /pdf|text|json|csv|xml|html|javascript|x-python/i.test(mime)) {
          image = { buffer: buf, mime: /pdf/i.test(mime) ? 'application/pdf' : 'text/plain' };
        } else if (media.kind !== 'document') {
          image = { buffer: buf, mime: mime || (media.kind === 'audio' ? 'audio/ogg' : 'image/jpeg') };
        } else {
          extra = '\n(Tipo de archivo no compatible: manda PDF, texto o ZIP.)';
        }
      }
      if (!q && !image && !extra) throw new Error('Escribe tu pregunta o manda una imagen, audio, PDF o ZIP.');
      const info = await identityCtx(ctx).catch(() => '');
      const botNum = ctx.sock?.user?.id ? num(ctx.sock.user.id) : 'desconocido';
      const system = `${SYSTEM}\nNúmero donde está vinculado el bot: +${botNum}.${info ? `\n${info}` : ''}`;
      const out = await geminiAny({ pref: 'gemini', system, text: (q || 'Describe o analiza esto.') + extra, image, maxTokens: 450, models: ['gemini-flash-lite-latest', 'gemini-flash-latest'] }, [cfg.geminiKey2, cfg.geminiKey, cfg.sharkKey]);
      await ctx.send({ text: waFormat(out) }, { quoted: ctx.m });
    },
  },
];
