import { db } from '../lib/db.js';
import { runtime } from '../lib/registry.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { dur } from '../lib/fmt.js';
import { num } from '../lib/msg.js';

const online = () => Object.values(db.bots.data.list).filter((b) => b.linked && runtime.get(b.id)?.status === 'online');
const hide = (n) => (n ? `+${String(n).slice(0, 4)}•••${String(n).slice(-4)}` : '—');

import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { UPLOADS } from '../config.js';
import { cfg } from '../config.js';
import { ffmpeg, tmpFile, rm } from '../lib/media.js';

export default [
  {
    name: 'setbanner', aliases: ['banner'], cat: 'socket', usage: '(responde a una imagen o envíala con el comando)', desc: 'Cambia el banner de este bot',
    run: async (ctx) => {
      const rec = ctx.rt.rec;
      const allowed = ctx.isOwner || rec.owner === ctx.uid;
      if (!allowed) throw new CmdError('Solo el dueño de este bot puede cambiar el banner.', 'BANNER');
      const media = ctx.media(['image']);
      if (!media) throw usageErr('Envía una imagen con el comando o responde a una imagen.');
      const raw = await media.download();
      // se guarda como JPG de 1080 px para que el menú cargue rápido
      const inp = tmpFile('img'); const out = tmpFile('jpg');
      fs.writeFileSync(inp, raw);
      try { await ffmpeg(['-i', inp, '-vf', 'scale=1080:-2', '-q:v', '4', out]); } finally { rm(inp); }
      const name = `${crypto.randomBytes(8).toString('hex')}.jpg`;
      fs.copyFileSync(out, path.join(UPLOADS, name)); rm(out);
      if (rec.banner) fs.rm(path.join(UPLOADS, rec.banner), { force: true }, () => {});
      rec.banner = name; db.bots.save();
      await ctx.send({ image: fs.readFileSync(path.join(UPLOADS, name)), caption: `✦ BANNER\n\n> ✎ Banner de *${rec.name}* cambiado.` }, { quoted: ctx.m });
    },
  },

  {
    name: 'bots', aliases: ['botslista', 'conectados'], cat: 'socket', usage: '', desc: 'Lista de bots conectados con su número',
    run: async (ctx) => {
      const list = online();
      const prim = ctx.isGroup ? db.chats.data.groups[ctx.chat]?.primary : null;
      if (!list.length) throw new CmdError('No hay bots conectados ahora mismo.', 'BOTS');
      const blocks = list.map((b, i) => {
        const up = runtime.get(b.id)?.startedAt ? dur(Date.now() - runtime.get(b.id).startedAt) : '—';
        return `❀ *${i + 1}. ${b.name}*${b.id === prim ? ' ★' : ''}\n> ✎ Número: *+${b.number}*\n> ✎ Activo: *${up}*`;
      });
      await ctx.send({ text: `✦ BOTS CONECTADOS (${list.length})\n\n${blocks.join('\n\n')}${prim ? '\n\n> ✎ ★ bot primario de este grupo' : ''}` }, { quoted: ctx.m });
    },
  },
  {
    name: 'setprimary', aliases: ['primario', 'botprimario'], cat: 'socket', usage: '@bot', desc: 'Elige el bot primario del grupo (menciona su cuenta)', group: true, admin: true,
    run: async (ctx) => {
      const t = ctx.target();
      const list = online();
      const digits = num(t || '') || (ctx.text || '').replace(/\D/g, '');
      const bot = list.find((b) => digits && (b.number === digits || b.lid === digits));
      if (!bot) throw usageErr('Menciona al bot. Ejemplo: .setprimary @bot (mira los bots con .bots)');
      ((db.chats.data.groups[ctx.chat] ||= {}).primary = bot.id); db.chats.save();
      await ctx.send({ text: `✦ BOT PRIMARIO\n\n> ✎ *${bot.name}* ahora es el bot primario de este grupo.\n> ✎ Todos los comandos aquí los ejecutará él.` }, { quoted: ctx.m });
    },
  },
  {
    name: 'quitarprimary', aliases: ['noprimary'], cat: 'socket', usage: '', desc: 'Quita el bot primario del grupo', group: true, admin: true,
    run: async (ctx) => {
      delete (db.chats.data.groups[ctx.chat] || {}).primary; db.chats.save();
      await ctx.send({ text: '❀ *Bot primario*\n> ✎ Ahora todos los bots conectados responden en este grupo.' }, { quoted: ctx.m });
    },
  },
];
