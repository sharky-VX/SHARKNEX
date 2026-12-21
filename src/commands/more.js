import fs from 'node:fs';
import { db } from '../lib/db.js';
import { user, save as saveEco, cooldown } from '../lib/eco.js';
import { getText, getJson } from '../lib/http.js';
import { cfg } from '../config.js';
import { ytdlp, rm } from '../lib/media.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { coins, clip } from '../lib/fmt.js';
import { num } from '../lib/msg.js';

const G = (uid) => (db.gacha.data.users[uid] ||= { chars: [], lastRoll: 0 });
const rnd = (a, b) => Math.floor(a + Math.random() * (b - a + 1));

export default [
  // ───── Descargas ─────
  {
    name: 'mediafire', aliases: ['mf'], cat: 'descargas', usage: '<enlace de mediafire>', desc: 'Descarga un archivo de MediaFire',
    run: async (ctx) => {
      const url = (ctx.text || ctx.quoted?.text || '').match(/https?:\/\/\S*mediafire\.com\/\S+/i)?.[0];
      if (!url) throw usageErr('Pásame un enlace de MediaFire.');
      const html = await getText(url, { timeout: 20000 });
      const link = html.match(/id="downloadButton"[^>]*href="([^"]+)"/i)?.[1] || html.match(/href="(https:\/\/download[^"]+)"/i)?.[1];
      const name = html.match(/<div class="filename">([^<]+)</i)?.[1]?.trim() || 'archivo';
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
    name: 'buscarpj', aliases: ['findpj', 'pjbuscar'], cat: 'gacha', usage: '<nombre>', desc: 'Busca un personaje de anime',
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Escribe el nombre del personaje.');
      const j = await getJson(`https://api.jikan.moe/v4/characters?q=${encodeURIComponent(ctx.text)}&limit=1`).catch(() => null);
      const d = j?.data?.[0];
      if (!d) throw new CmdError('No encontré ese personaje.', 'GACHA');
      await ctx.card({ title: 'Personaje', rows: [['Nombre', d.name], ['Favoritos', d.favorites ?? 0], ['Ficha', d.url]], image: { url: d.images?.jpg?.image_url } });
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
