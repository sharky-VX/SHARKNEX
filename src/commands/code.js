import { db } from '../lib/db.js';
import { cfg } from '../config.js';
import { createSub, pairBot, deleteBot, fmtCode, view } from '../lib/bot-manager.js';
import { runtime } from '../lib/registry.js';
import { CmdError } from '../lib/errors.js';
import { num } from '../lib/msg.js';

const mine = (uid) => Object.values(db.bots.data.list).filter((b) => b.type === 'sub' && b.owner === uid);

// Instrucciones en un mensaje y el código suelto en otro, con el botón "Copiar código" debajo
async function sendCode(ctx, code, body) {
  const instr = await ctx.send({ text: `✦ *VINCULAR NÚMERO* ✦\n\n${body}\n\n> ✎ El código vence y se borra en *2 minutos*.` }, { quoted: ctx.m });
  let codeMsg;
  try {
    codeMsg = await ctx.sock.sendMessage(ctx.chat, {
      text: `❀ *Código de vinculación*\n\n\`\`\`${code}\`\`\``,
      footer: 'Toca el botón para copiar el código',
      interactiveButtons: [{ name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: 'Copiar código', id: 'copy_sharknex', copy_code: code }) }],
    }, { quoted: ctx.m });
  } catch {
    codeMsg = await ctx.send({ text: `❀ *Código de vinculación*\n\n\`\`\`${code}\`\`\`` }, { quoted: ctx.m });
  }
  const keys = [instr?.key, codeMsg?.key].filter(Boolean);
  // se borran solos a los 2 minutos (el código ya no sirve)
  setTimeout(() => {
    for (const k of keys) ctx.sock.sendMessage(ctx.chat, { delete: k }).catch(() => {});
  }, 120000);
  return keys;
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
      // si el sub bot es nuevo y no se vincula en 2 minutos, se elimina (no aparece en la web)
      if (!existing) {
        setTimeout(() => {
          const cur = db.bots.data.list[rec.id];
          if (cur && view(cur).status !== 'online') deleteBot(rec.id).catch(() => {});
        }, 120000);
      }
      const keys = await sendCode(ctx, r.shown, [
        '✦ Vincula tu WhatsApp en 4 pasos',
        '> ✎ 1. Abre WhatsApp y toca los tres puntos ⋮',
        '> ✎ 2. Entra a *Dispositivos vinculados*',
        '> ✎ 3. Toca *Vincular un dispositivo* y luego *Vincular con número de teléfono*',
        '> ✎ 4. Escribe el código que te mando abajo',
      ].join('\n'));

      // cuando el sub bot se conecte: mensaje de éxito y se borran las instrucciones y el código
      const live = runtime.get(rec.id);
      if (live) live.onLinked = async () => {
        const num2 = live.rec.number || uid;
        const ok = await ctx.sock.sendMessage(ctx.chat, { text: `✦ VINCULACIÓN EXITOSA\n\n> ✎ Bot: *${live.rec.name}*\n> ✎ Número: *+${num2}*\n> ✎ Estado: *en línea*\n\n> ✎ Ya puedes usar tu bot. Escribe *menu* para ver los comandos.` }, { quoted: ctx.m });
        for (const key of keys) await ctx.sock.sendMessage(ctx.chat, { delete: key }).catch(() => {});
        return ok;
      };
    },
  },
];
