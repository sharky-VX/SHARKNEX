import fs from 'node:fs';
import { db } from '../lib/db.js';
import { user, save as saveEco, cooldown } from '../lib/eco.js';
import { getText, getJson } from '../lib/http.js';
import { cfg } from '../config.js';
import { ytdlp, rm } from '../lib/media.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { coins, clip } from '../lib/fmt.js';
import { num } from '../lib/msg.js';
import { sendImg } from '../lib/imgsend.js';

const G = (uid) => (db.gacha.data.users[uid] ||= { chars: [], lastRoll: 0 });
const rnd = (a, b) => Math.floor(a + Math.random() * (b - a + 1));

export default [
  // ───── Descargas ─────
  {
    name: 'mediafire', aliases: ['mf'], cat: 'descargas', usage: '<enlace de mediafire>', desc: 'Descarga un archivo de MediaFire',
    run: async (ctx) => {
      const url = (ctx.text || ctx.quoted?.text || '').match(/https?:\/\/\S*mediafire\.com\/\S+/i)?.[0];
      if (!url) throw usageErr('Pásame un enlace de MediaFire.');
      // MediaFire bloquea peticiones sin navegador: se manda una cabecera de Chrome
      const page = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36', accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(20000) }).then((x) => x.text()).catch(() => '');
      const html = page;
      const cands = [
        html.match(/<a[^>]*id="downloadButton"[^>]*href="([^"]+)"/i)?.[1],
        html.match(/<a[^>]*href="([^"]+)"[^>]*id="downloadButton"/i)?.[1],
        html.match(/aria-label="Download file"[^>]*href="([^"]+)"/i)?.[1],
        html.match(/href="(https?:\/\/download[^"]+)"/i)?.[1],
        html.match(/"(https?:\/\/download\d*\.mediafire\.com\/[^"\\]+)"/i)?.[1],
      ];
      let link = cands.find(Boolean);
      const UA_H = { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36' };
      if (link) link = link.replace(/&amp;/g, '&').replace(/^\/\//, 'https://');
      // si el botón lleva a la página del archivo, se sigue esa página hasta el enlace directo
      if (link && !/download\d*\.mediafire\.com/i.test(link)) {
        const p2 = await fetch(link, { headers: UA_H, redirect: 'follow', signal: AbortSignal.timeout(20000) }).then((x) => x.text()).catch(() => '');
        link = p2.match(/https?:\/\/download\d*\.mediafire\.com\/[^"'\s<>\\]+/i)?.[0] || p2.match(/href="(https?:\/\/download[^"]+)"/i)?.[1] || link;
      }
      const name = html.match(/<div class="filename">([^<]+)</i)?.[1]?.trim() || decodeURIComponent(url.split('/').pop().split('?')[0] || 'archivo');
      const size = html.match(/<li>\s*<span>([\d.]+ ?[KMG]B)<\/span>/i)?.[1] || '—';
      if (!link) throw new CmdError('No encontré el botón de descarga. Puede ser privado o estar caído.', 'MEDIAFIRE');
      await ctx.card({ title: 'MediaFire', rows: [['Archivo', clip(name, 60)], ['Tamaño', size], ['Enlace', url]] });
      await ctx.send({ document: { url: link.replace(/&amp;/g, '&') }, fileName: name, mimetype: 'application/octet-stream' });
    },
  },
  {
    name: 'apk', aliases: ['descargarapk'], cat: 'descargas', usage: '<enlace directo .apk o de APKPure>', desc: 'Descarga un archivo APK',
    run: async (ctx) => {
      const url = (ctx.text || ctx.quoted?.text || '').match(/https?:\/\/\S+/i)?.[0];
      if (!url) throw usageErr('Pásame el enlace de la APK (directo o de APKPure / APKMirror).');
      if (/\.apk(\?|$)/i.test(url)) {
        await ctx.card({ title: 'APK', rows: [['Enlace', url]] });
        return ctx.send({ document: { url }, fileName: url.split('/').pop().split('?')[0] || 'app.apk', mimetype: 'application/vnd.android.package-archive' });
      }
      throw new CmdError('Ese enlace no es una APK directa. Pásame el enlace que termina en .apk.', 'APK');
    },
  },
  // ───── Gacha ─────
  {
    name: 'buscarpj', aliases: ['findpj', 'pjbuscar'], cat: 'gacha', usage: '<nombre>', desc: 'Busca un personaje de anime (con foto)',
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Escribe el nombre del personaje.');
      const r = await fetch('https://graphql.anilist.co', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: 'query($s:String){ Character(search:$s){ name{full} image{large} favourites gender description(asHtml:false) media(perPage:1){nodes{title{romaji}}} } }', variables: { s: ctx.text } }),
        signal: AbortSignal.timeout(8000) }).then((x) => x.json()).catch(() => null);
      const d = r?.data?.Character;
      if (!d) throw new CmdError(`No encontré a "${ctx.text}". Prueba con el nombre completo en inglés o japonés.`, 'GACHA');
      const desc = String(d.description || '').replace(/<[^>]+>|__|~!|!~/g, '').replace(/\s+/g, ' ').trim().slice(0, 200);
      await sendImg(ctx, d.image?.large, `✦ *PERSONAJE*\n\n❀ *${d.name?.full || ctx.text}*\n> ✎ Anime: *${d.media?.nodes?.[0]?.title?.romaji || '—'}*\n> ✎ Género: *${d.gender || '—'}*\n> ✎ Favoritos: *${(d.favourites || 0).toLocaleString('es')}*${desc ? `\n\n${desc}${desc.length >= 200 ? '…' : ''}` : ''}`, { quoted: ctx.m });
    },
  },
  {
    name: 'rolls', aliases: ['cuentarolls'], cat: 'gacha', usage: '', desc: 'Cuántos personajes tienes y su valor',
    run: async (ctx) => {
      const g = G(ctx.uid);
      await ctx.card({ title: 'Gacha', rows: [['Personajes', g.chars.length], ['Valor total', coins(g.chars.reduce((a, c) => a + c.value, 0))]] });
    },
  },
  {
    name: 'mejorpj', aliases: ['topwaifu'], cat: 'gacha', usage: '', desc: 'Tu personaje de más valor',
    run: async (ctx) => {
      const g = G(ctx.uid);
      if (!g.chars.length) throw new CmdError('Aún no tienes personajes.', 'GACHA');
      const best = [...g.chars].sort((a, b) => b.value - a.value)[0];
      await ctx.card({ title: 'Mejor personaje', rows: [['Nombre', best.name], ['Rareza', best.rarity], ['Valor', coins(best.value)]] });
    },
  },
  // ───── Economía ─────
  {
    name: 'cofre', aliases: ['chest'], cat: 'economia', usage: '', desc: 'Cofre semanal con monedas y premio raro',
    run: async (ctx) => {
      const u = user(ctx.uid, ctx.pushName);
      cooldown(u.lastChest || 0, 7 * 24 * 3600e3);
      const gain = Math.round(rnd(2000, 5000) * 1.7); u.cash += gain; u.lastChest = Date.now(); saveEco();
      await ctx.card({ title: 'Cofre', rows: [['Ganaste', coins(gain)], ['Cartera', coins(u.cash)]] });
    },
  },
  {
    name: 'robar', aliases: ['rob', 'steal'], cat: 'economia', usage: '@usuario', desc: 'Intenta robar monedas (puedes perder)',
    run: async (ctx) => {
      const t = ctx.target();
      if (!t) throw usageErr('Menciona o responde a quien robarás.');
      if (num(t) === ctx.uid) throw new CmdError('No te puedes robar a ti mismo.');
      const u = user(ctx.uid, ctx.pushName); cooldown(u.lastRob || 0, 30 * 60e3);
      const v = user(num(t));
      if (v.cash < 100) throw new CmdError('Esa persona no tiene suficiente en mano.');
      u.lastRob = Date.now();
      const ok = Math.random() < 0.45;
      const amt = Math.min(v.cash, rnd(50, Math.floor(v.cash * 0.3)));
      if (ok) { v.cash -= amt; u.cash += amt; } else { const fine = Math.min(u.cash, rnd(50, 300)); u.cash -= fine; v.cash += fine; }
      saveEco();
      await ctx.card({ title: 'Robo', rows: [['Resultado', ok ? `robaste ${coins(amt)}` : 'te atraparon'], ['Cartera', coins(u.cash)]], mentions: [t] });
    },
  },
  {
    name: 'trabajo+', aliases: ['empleo'], cat: 'economia', usage: '', desc: 'Trabajo que paga más (cada 30 min)',
    run: async (ctx) => {
      const u = user(ctx.uid, ctx.pushName); cooldown(u.lastJob || 0, 30 * 60e3);
      const gain = Math.round(rnd(600, 1400) * 1.7); u.cash += gain; u.lastJob = Date.now(); saveEco();
      await ctx.card({ title: 'Empleo', rows: [['Pago', coins(gain)], ['Cartera', coins(u.cash)]] });
    },
  },
];
