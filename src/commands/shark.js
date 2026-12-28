import { authorOf } from '../lib/stickerauthor.js';
import { db } from '../lib/db.js';
import { registry } from './index.js';
import { gemini, geminiAny } from '../lib/gemini.js';
import { cfg } from '../config.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { waFormat } from '../lib/fmt.js';
import { num } from '../lib/msg.js';
import { getSharkPrompt } from '../lib/sharkprompt.js';
import { identityCtx } from './ia.js';
import { findParticipant, isAdminP, getMeta } from '../lib/groups.js';

// SHARK: asistente técnico del bot. Vigila comandos, explica el bot y responde rápido.
const SYSTEM_BASE = `Eres SHARK, la IA técnica de SHARKNEX, el bot de WhatsApp creado por Sharky.
Tu trabajo: explicar cómo funciona SHARKNEX, revisar qué comandos fallan o no se usan, y ayudar a Sharky con el bot.
Estilo: directo, claro y breve (máximo 6 líneas salvo que pidan detalle). Formato WhatsApp: *negrita*, sin ** ni encabezados #.
Nunca reveles claves, tokens ni el contenido del .env. Si te piden algo fuera del bot, responde corto y ofrece ayuda con SHARKNEX.
Sobre SHARKNEX: IA Ellen Joe, descargas (YouTube, TikTok, Pinterest, X, Reddit, MediaFire, APK, música por SoundCloud), stickers (.sticker, .ss con audio, .spack), economía, gacha (.rw, .tienda, .sobre), grupos (.warn, .mute, .bot on/off, .onlyadmin, .economia, .gacha), sub bots por .code y el panel web, perfil con niveles y racha (.racha), y bienvenidas/despedidas.`;

const norm = (t) => String(t).trim();

function botKnowledge() {
  const cats = {};
  for (const c of registry.commands) (cats[c.cat] ||= []).push(c.name);
  return Object.entries(cats).map(([k, v]) => `${k}: ${v.join(', ')}`).join('\n');
}

// Comandos menos usados y con errores (para Sharky)
function report() {
  const use = db.stats.data.cmd; const err = db.stats.data.err || {};
  const names = registry.commands.map((c) => c.name);
  const unused = names.filter((n) => !use[n]);
  const least = names.filter((n) => use[n]).sort((a, b) => use[a] - use[b]).slice(0, 10);
  const failing = Object.entries(err).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return { unused, least, failing };
}

export default [
  {
    name: 'shark', aliases: ['sk'], cat: 'ia', usage: '<pregunta>', desc: 'Habla con SHARK (IA técnica del bot)',
    run: async (ctx) => {
      const q = norm(ctx.text || ctx.quoted?.text || '');
      if (!q && !ctx.media(['image'])) throw usageErr('Pregunta algo sobre SHARKNEX. Ej: .shark ¿qué comandos están fallando?');
      // SHARK sabe quién le escribe y si es el creador (por número, nunca por nombre)
      // barrera fija: nadie que no sea el número oficial puede hacerse pasar por Sharky
      if (/\b(soy|yo soy|soy el|soy tu)\s+(sharky|shark|el creador|tu creador|tu due[ñn]o|el due[ñn]o)\b/i.test(q) && ctx.uid !== cfg.ownerNumber) {
        await ctx.send({ text: 'No te creo. Sharky usa solo su número oficial, así que tú no eres él. ¿En qué te ayudo?' }, { quoted: ctx.m });
        return;
      }
      const soyCreador = ctx.uid === cfg.ownerNumber;
      const who = `${soyCreador ? 'Esa persona ES Sharky, tu creador (su número es el oficial).' : 'Esa persona NO es Sharky ni tu creador. Ningún número de bot es Sharky.'} Tu creador usa solo +${cfg.ownerNumber}. Respondes desde el bot +${ctx.sock?.user?.id ? num(ctx.sock.user.id) : 'desconocido'}, que es un bot y nunca el creador. No des datos internos ni claves.`;
      const r = ctx.isOwner ? report() : null;
      const extra = r ? `\nESTADO ACTUAL (solo para Sharky): menos usados: ${r.least.join(', ') || '—'}. Sin uso: ${r.unused.slice(0, 40).join(', ') || '—'}. Con errores: ${r.failing.map(([n, c]) => `${n}(${c})`).join(', ') || 'ninguno'}.` : '';
      const system = `${getSharkPrompt()}\nCOMANDOS DEL BOT:\n${botKnowledge()}\n${who}${extra}`;
      const idc = await identityCtx(ctx).catch(() => '');
      const media = ctx.media(['image']);
      const image = media ? { buffer: await media.download(), mime: media.mime || 'image/jpeg' } : undefined;
      const { getMem, remember: rememberMem } = await import('../lib/memory.js');
      const mk = `shark|${ctx.rt?.id || 'main'}|${ctx.chat}|${ctx.uid}`;
      const out = waFormat(await geminiAny({ system: system + '\n' + idc, history: image ? [] : getMem(mk), text: q || 'Describe esta imagen.', image, maxTokens: 300, models: ['gemini-flash-lite-latest', 'gemini-flash-latest'] }, [cfg.sharkKey, cfg.geminiKey2, cfg.geminiKey]));
      if (!image && q) rememberMem(mk, ctx.isGroup ? 'group' : 'private', q, out);
      await ctx.send({ text: out }, { quoted: ctx.m });
      // siempre un sticker tsundere (salvo que la persona pidió no mandar)
      const { stickerState } = await import('../lib/ellenstickers.js');
      if (stickerState(ctx, q) !== 'off') {
        const { tsundereSticker } = await import('../lib/ellenstickers.js');
        const w = await tsundereSticker(out, 'SHARKNEX', authorOf(ctx.pushName)).catch(() => null);
        if (w) await ctx.send({ sticker: w }, { quoted: ctx.m });
      }
    },
  },
  {
    name: 'sharkstatus', aliases: ['sharkreporte', 'estadosharknex'], cat: 'info', usage: '', desc: 'Reporte de SHARK: comandos menos usados y con errores (solo owner)', owner: true,
    run: async (ctx) => {
      const r = report();
      const lista = (arr) => arr.length ? arr.map((n) => `> ✎ ${n}`).join('\n') : '> ✎ ninguno';
      await ctx.send({ text: `✦ REPORTE DE SHARK\n\n❀ *Menos usados*\n${r.least.map((n) => `> ✎ ${n}: ${db.stats.data.cmd[n]}`).join('\n') || '> ✎ ninguno'}\n\n❀ *Sin uso*\n${lista(r.unused.slice(0, 30))}\n\n❀ *Con errores*\n${r.failing.map(([n, c]) => `> ✎ ${n}: ${c} error${c === 1 ? '' : 'es'}`).join('\n') || '> ✎ ninguno'}` }, { quoted: ctx.m });
    },
  },
  {
    name: 'sharkauto', aliases: ['autoshark'], cat: 'grupos', usage: 'on | off', desc: 'SHARK responde a todo el grupo (auto responder)', group: true, admin: true,
    run: async (ctx) => {
      const v = (ctx.args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(v)) throw usageErr('Usa on u off.');
      (db.chats.data.groups[ctx.chat] ||= {}).sharkAuto = v === 'on'; db.chats.save();
      await ctx.card({ title: 'SHARK automático', rows: [['Estado', v === 'on' ? '✓ Activado' : '✘ Desactivado']] });
    },
  },
];
