import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { ASSETS, cfg } from '../config.js';
import { ffmpeg, tmpFile, rm } from '../lib/media.js';
import { db } from '../lib/db.js';
import { bannerBuffer } from '../lib/banner.js';
import { stats } from '../lib/registry.js';
import { bold, rowsText, card, dur, phrase } from '../lib/fmt.js';
import { num } from '../lib/msg.js';
import { CmdError } from '../lib/errors.js';

const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const ownerOf = (rec) => (rec.type === 'main' ? cfg.ownerName : db.users.data.list[rec.owner]?.name || cfg.ownerName);

// Banner público y enlace a la web (sirve en cualquier WhatsApp, sin descargar la imagen)
const WEB = 'https://sharknex-web.vercel.app';
const FOOT = '𓆩 ᴘᴏᴡᴇʀᴇᴅ ʙʏ 𓆪 𝑺𝑯𝑨𝑹𝑲𝒀 ♛';
// parte un texto largo en mensajes de hasta ~3500 caracteres, cortando entre bloques
const splitText = (t, max = 3500) => { const out = []; let cur = ''; for (const b of t.split('\n\n')) { if ((cur + '\n\n' + b).length > max && cur) { out.push(cur); cur = b; } else cur = cur ? cur + '\n\n' + b : b; } if (cur) out.push(cur); return out; };
const webAd = (title, thumb) => ({ externalAdReply: { title: title || 'SHARKNEX', body: FOOT, thumbnail: thumb, sourceUrl: WEB, mediaType: 1, renderLargerThumbnail: true, showAdAttribution: false } });

function header(ctx) {
  const rec = ctx.rt.rec;
  const rows = [
    ['Bot', rec.name || 'ELLEN JOE'],
    ['Prefijos', (rec.prefixes?.length ? rec.prefixes : ['none']).join(' ')],
    ['Owner', ownerOf(rec)],
    ['Modo', rec.mode || 'public'],
    ['CMDS', ctx.registry.commands.length],
  ];
  return `𓆩 ${bold(String(rec.name || 'ELLEN JOE').toUpperCase())}𝕏 𓆪\n\n${rowsText(rows)}\n\n> 𓆩✰𓆪 Hola @${num(ctx.sender)}, bienvenido a la elite.\n> 𓆩☪\uFE0E𓆪 "No me hagas trabajar extra... pero si es necesario, seré rápida y letal." ── Ellen Joe\n\n> 𓆩✦𓆪 *Visita nuestra web:*\n> https://sharknex-web.vercel.app`;
}

function catBlock(cat, cmds) {
  let s = `   ❀ 𓆩 ${bold(cat.label)} 𓆪 ❀\n│`;
  for (const c of cmds) {
    const names = [c.name, ...(c.aliases || [])].join(' / ');
    s += `\n│ ✦ *${names}*${c.usage ? ` ${c.usage}` : ''}\n│    ˚ʚ ${bold(c.desc)} ɞ˚\n│`;
  }
  return s;
}

function indexBlock(reg) {
  let s = `   ❀ 𓆩 ${bold('CATEGORÍAS')} 𓆪 ❀\n│`;
  for (const cat of reg.CATS) {
    const cmds = reg.commands.filter((c) => c.cat === cat.id && !c.owner);
    s += `\n│ ✦ *menu ${cat.id}*  (${cmds.length})\n│    ˚ʚ ${cmds.map((c) => c.name).join(' · ')} ɞ˚\n│`;
  }
  return `${s}\n\n> ✎ ${bold('menu')}: *todos los comandos*\n> ✎ ${bold('menu cats')}: *solo categorías*\n> ✎ ${bold('menu <comando>')}: *ayuda de uno*`;
}

// Textos del menú calculados una sola vez (los comandos no cambian mientras corre el bot)
let fullList = null;
// Miniatura del banner por bot: se recalcula cuando cambias la imagen desde la web
const thumbs = new Map();
async function smallBanner(rec, img) {
  const key = `${rec.id}:${rec.banner || 'default'}`;
  if (thumbs.has(key)) return thumbs.get(key);
  const inp = tmpFile('jpg'); const out = tmpFile('jpg');
  let res = img;
  try {
    fs.writeFileSync(inp, img);
    await ffmpeg(['-i', inp, '-vf', 'scale=640:-2', '-q:v', '6', out]);
    res = fs.readFileSync(out);
  } catch { /* usa la imagen original */ } finally { rm(inp, out); }
  if (thumbs.size > 200) thumbs.delete(thumbs.keys().next().value);
  thumbs.set(key, res);
  return res;
}

async function menu(ctx) {
  const reg = ctx.registry;
  const rec = ctx.rt.rec;
  const arg = norm(ctx.args[0] || '');
  const mentions = [ctx.sender];
  const img = bannerBuffer(rec);
  const opts = { forward: true, quoted: ctx.m };

  // menu: banner + TODOS los comandos (la lista va en un solo mensaje de texto)
  if (!arg) {
    // un solo mensaje: foto del banner con todo el menú como pie; si WhatsApp lo rechaza por tamaño, vista previa grande con el mismo texto
    const all = reg.CATS.map((cat) => catBlock(cat, reg.commands.filter((c) => c.cat === cat.id && !c.owner))).join('\n\n');
    const full = `${header(ctx)}\n\n${all}`;
    // un solo mensaje: foto del banner con todo el menú como pie; si WhatsApp lo rechaza por tamaño, vista previa grande con el mismo texto
    const thumb = await smallBanner(rec, img);
    try {
      return await ctx.send({ image: img, caption: full, mentions }, opts);
    } catch {
      return ctx.send({
        text: full, mentions,
        contextInfo: { externalAdReply: { title: cfg.channelName, body: `${rec.name || cfg.brand} · ${reg.commands.filter((c) => !c.owner).length} comandos`, thumbnail: thumb, mediaType: 1, renderLargerThumbnail: true, showAdAttribution: false, sourceUrl: cfg.channelLink } },
      }, opts);
    }
  }
  // menu cats: UN solo mensaje, banner + encabezado + categorías (cabe en el pie de la foto)
  if (['cats', 'categorias', 'categorías'].includes(arg)) {
    const lines = reg.CATS.map((c) => `> ✎ ${bold(c.label)}: *${reg.commands.filter((x) => x.cat === c.id && !x.owner).length}*`).join('\n');
    const cap = `${header(ctx)}\n\n❀ *Categorías*\n${lines}\n\n> ✎ ${bold('menu <categoría>')}: *ver sus comandos*`;
    return ctx.send({ image: await smallBanner(rec, img), caption: cap, mentions }, opts);
  }
  const cat = reg.CATS.find((c) => norm(c.id) === arg || norm(c.label) === arg);
  if (cat) {
    // foto completa del banner con la lista de la categoría como pie; si WhatsApp la rechaza, vista previa grande
    const list = reg.commands.filter((c) => c.cat === cat.id && !c.owner);
    const body = catBlock(cat, list);
    try {
      return await ctx.send({ image: img, caption: body, mentions }, opts);
    } catch {
      return ctx.send({
        text: body, mentions,
        contextInfo: { externalAdReply: { title: `${cfg.brand} · ${cat.label}`, body: `${list.length} comandos`, thumbnail: await smallBanner(rec, img), mediaType: 1, renderLargerThumbnail: true, showAdAttribution: false, sourceUrl: cfg.channelLink } },
      }, opts);
    }
  }
  const cmd = reg.byName.get(arg);
  if (cmd) {
    return ctx.card({
      title: 'Ayuda',
      rows: [['Comando', cmd.name], ['Alias', (cmd.aliases || []).join(', ') || '—'], ['Categoría', cmd.cat], ['Uso', `${cmd.name} ${cmd.usage || ''}`.trim()], ['Qué hace', cmd.desc]],
    });
  }
  throw new CmdError(`No encontré "${ctx.args[0]}". Prueba con menu o menu cats.`);
}

export default [
  { name: 'menu', aliases: ['help', 'ayuda', 'comandos'], cat: 'info', usage: '[categoría | all | comando]', desc: 'Menú con banner (también por categoría)', run: menu },
  {
    name: 'owner', aliases: ['creador', 'dueno'], cat: 'info', usage: '', desc: 'Contacto del owner',
    run: async (ctx) => {
      await ctx.card({ title: 'Owner', rows: [['Nombre', cfg.ownerName], ['Número', cfg.ownerDisplay], ['Chat', `https://wa.me/${cfg.ownerNumber}`]] });
      const vcard = `BEGIN:VCARD\nVERSION:3.0\nFN:${cfg.ownerName}\nORG:${cfg.brand};\nTEL;type=CELL;type=VOICE;waid=${cfg.ownerNumber}:${cfg.ownerDisplay}\nEND:VCARD`;
      await ctx.send({ contacts: { displayName: cfg.ownerName, contacts: [{ vcard }] } });
    },
  },
  {
    name: 'infobot', aliases: ['info', 'estado', 'botinfo', 'runtime'], cat: 'info', usage: '', desc: 'Estado, memoria y tiempo activo del bot',
    run: async (ctx) => {
      const rec = ctx.rt.rec; const s = stats();
      const mb = (b) => `${(b / 1048576).toFixed(0)} MB`;
      await ctx.card({
        title: 'Info del bot',
        rows: [
          ['Bot', rec.name], ['Activo', dur(ctx.rt.startedAt ? Date.now() - ctx.rt.startedAt : 0)],
          ['Bots', `${s.online} en línea de ${s.total}`], ['CMDS', ctx.registry.commands.length],
          ['RAM', `${mb(process.memoryUsage().rss)} de ${mb(os.totalmem())}`], ['Node', process.version],
        ],
      });
    },
  },
  {
    name: 'canal', aliases: ['channel'], cat: 'info', usage: '', desc: 'Canal oficial de SHARKNEX',
    run: async (ctx) => ctx.card({ title: 'Canal', rows: [['Canal', cfg.channelName], ['Enlace', cfg.channelLink]], forward: true }),
  },
  {
    name: 'serbot', aliases: ['subbot'], cat: 'socket', usage: '', desc: 'Cómo crear tu propio sub bot',
    run: async (ctx) => ctx.card({
      title: 'Sub bot',
      rows: [['Panel', cfg.publicUrl || `pídele el enlace a ${cfg.ownerName}`], ['Código', 'SHAR-KNEX']],
      body: '│ ✦ *1.* Crea tu cuenta en el panel.\n│ ✦ *2.* Entra a Vincular y escribe tu número.\n│ ✦ *3.* En WhatsApp: Dispositivos vinculados, Vincular con número, y pon el código.\n│ ✦ *4.* Personaliza tu banner y prefijo.',
    }),
  },
  {
    name: 'prefijos', aliases: ['prefix', 'prefijo'], cat: 'socket', usage: '', desc: 'Prefijos activos de este bot',
    run: async (ctx) => ctx.card({ title: 'Prefijos', rows: [['Activos', (ctx.rt.rec.prefixes || ['none']).join('  ')], ['Opciones', '/  .  #  !  none']], body: 'none significa que puedes escribir el comando sin prefijo.' }),
  },
];
