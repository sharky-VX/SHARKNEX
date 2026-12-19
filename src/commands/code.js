import { db } from '../lib/db.js';
import { cfg } from '../config.js';
import { createSub, pairBot, deleteBot, fmtCode, view } from '../lib/bot-manager.js';
import { runtime } from '../lib/registry.js';
import { CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';

const mine = (uid) => Object.values(db.bots.data.list).filter((b) => b.type === 'sub' && b.owner === uid);

// Instrucciones en el mismo chat y, aparte, el código suelto con botón para copiar
async function sendCode(ctx, code, body) {
  await ctx.send({ text: body }, { quoted: ctx.m });
  try {
    return await ctx.sock.sendMessage(ctx.chat, {
      text: code,
      footer: 'Toca el botón para copiar el código',
      interactiveButtons: [{ name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: 'Copiar código', id: 'copy_sharknex', copy_code: code }) }],
    });
  } catch {
    return ctx.send({ text: code });
  }
}

export default [
  {
    name: 'code', aliases: ['vincular', 'vincula', 'serbot'], cat: 'socket', usage: '', desc: 'Vincula tu WhatsApp como sub bot y te manda el código',
    run: async (ctx) => {
      const uid = ctx.uid;
      if (!/^\d{8,15}$/.test(uid)) throw new CmdError('No pude leer tu número. Escribe el comando desde tu cuenta personal.', 'CODE');

      // ya tiene un sub bot vinculado: solo le recordamos cómo entrar al panel
      const existing = mine(uid)[0];
      if (existing && runtime.get(existing.id)?.status === 'online') {
        return ctx.card({ title: 'Ya estás vinculado', rows: [['Bot', existing.name], ['Número', `+${uid}`], ['Panel', cfg.publicUrl || 'pide el enlace al owner']] });
      }
      const max = cfg.maxPerUser;
      if (mine(uid).length >= max) throw new CmdError(`Ya tienes ${max} sub bots. Elimina uno desde el panel.`, 'CODE');

      const rec = existing || createSub(uid, ctx.pushName || 'SHARKNEX');
      const r = await pairBot(rec.id, uid).catch(async (e) => {
        if (!existing) await deleteBot(rec.id).catch(() => {});
        throw new CmdError(e.message, 'CODE');
      });
      await sendCode(ctx, r.shown, [
        '✦ Vincula tu WhatsApp en 4 pasos',
        '> ✎ 1. Abre WhatsApp y toca los tres puntos ⋮',
        '> ✎ 2. Entra a *Dispositivos vinculados*',
        '> ✎ 3. Toca *Vincular un dispositivo* y luego *Vincular con número de teléfono*',
        '> ✎ 4. Escribe el código que te mando abajo',
      ].join('\n'));
    },
  },
];
