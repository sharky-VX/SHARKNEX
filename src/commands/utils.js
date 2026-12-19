import { getJson, getBuf, getText } from '../lib/http.js';
import { usageErr, CmdError } from '../lib/errors.js';
import { clip, dur } from '../lib/fmt.js';

// calculadora segura (sin eval)
function evaluate(src) {
  const str = src.replace(/(?<=[\d)\s])\s*[x×]\s*(?=[\d(.])/gi, '*').replace(/÷/g, '/').replace(/,/g, '.');
  if (str.length > 120) throw new Error('largo');
  const toks = []; const re = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([()+\-*/%^]))/y; let pos = 0;
  while (pos < str.length) {
    re.lastIndex = pos;
    const m = re.exec(str);
    if (!m) { if (str.slice(pos).trim() === '') break; throw new Error('bad'); }
    toks.push(m[1] !== undefined ? parseFloat(m[1]) : m[2]); pos = re.lastIndex;
  }
  let i = 0;
  const peek = () => toks[i]; const next = () => toks[i++];
  const primary = () => {
    const t = next();
    if (typeof t === 'number') return t;
    if (t === '(') { const v = expr(); if (next() !== ')') throw new Error('bad'); return v; }
    if (t === '-') return -pow();
    if (t === '+') return pow();
    throw new Error('bad');
  };
  const pow = () => { const b = primary(); if (peek() === '^') { next(); return b ** pow(); } return b; };
  const term = () => { let v = pow(); while (['*', '/', '%'].includes(peek())) { const o = next(); const r = pow(); v = o === '*' ? v * r : o === '/' ? v / r : v % r; } return v; };
  const expr = () => { let v = term(); while (['+', '-'].includes(peek())) { const o = next(); const r = term(); v = o === '+' ? v + r : v - r; } return v; };
  const v = expr();
  if (i !== toks.length || !Number.isFinite(v)) throw new Error('bad');
  return v;
}

export default [
  {
    name: 'ping', aliases: ['p', 'latencia'], cat: 'utils', usage: '', desc: 'Velocidad real del bot',
    run: async (ctx) => {
      const t0 = process.hrtime.bigint();
      const sent = await ctx.send({ text: '> 𓆩 𝗦𝗛𝗔𝗥𝗞𝗡𝗘𝗫𝕏𓆪' });
      const rtt = Math.max(1, Math.round(Number(process.hrtime.bigint() - t0) / 1e6));
      const text = `❀ *Pong*\n> ⴵ ${rtt} ms`;
      await ctx.sock.sendMessage(ctx.chat, { text, edit: sent.key }).catch(() => ctx.send({ text }));
    },
  },
  {
    name: 'calc', aliases: ['calcular', 'calculadora'], cat: 'utils', usage: '<2+2*5>', desc: 'Calculadora',
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Escribe una operación.');
      let r;
      try { r = evaluate(ctx.text); } catch { throw new CmdError('No entendí esa operación. Usa números y + - * / % ^ ( ).'); }
      await ctx.card({ title: 'Calculadora', rows: [['Operación', clip(ctx.text, 60)], ['Resultado', String(+r.toFixed(10))]] });
    },
  },
  {
    name: 'clima', aliases: ['weather', 'tiempo'], cat: 'utils', usage: '<ciudad>', desc: 'Clima actual de una ciudad',
    run: async (ctx) => {
      if (!ctx.text) throw usageErr('Dime la ciudad.');
      let j;
      try { j = await getJson(`https://wttr.in/${encodeURIComponent(ctx.text)}?format=j1&lang=es`, { timeout: 15000 }); } catch { throw new CmdError('No pude consultar el clima ahora.'); }
      const c = j.current_condition?.[0]; const a = j.nearest_area?.[0];
      if (!c) throw new CmdError('No encontré esa ciudad.');
      const place = [a?.areaName?.[0]?.value, a?.country?.[0]?.value].filter(Boolean).join(', ') || ctx.text;
      await ctx.card({
        title: 'Clima',
        rows: [['Lugar', place], ['Estado', c.lang_es?.[0]?.value || c.weatherDesc?.[0]?.value || '—'], ['Temp', `${c.temp_C} °C (sensación ${c.FeelsLikeC} °C)`], ['Humedad', `${c.humidity}%`], ['Viento', `${c.windspeedKmph} km/h`]],
      });
    },
  },
  {
    name: 'qr', aliases: ['codigoqr'], cat: 'utils', usage: '<texto o enlace>', desc: 'Genera un código QR',
    run: async (ctx) => {
      const t = ctx.text || ctx.quoted?.text;
      if (!t) throw usageErr('Dime qué texto o enlace convertir.');
      const buf = await getBuf(`https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=12&data=${encodeURIComponent(t)}`);
      await ctx.card({ title: 'QR', rows: [['Contenido', clip(t, 80)]], image: buf });
    },
  },
  {
    name: 'acortar', aliases: ['short', 'tinyurl'], cat: 'utils', usage: '<enlace>', desc: 'Acorta un enlace largo',
    run: async (ctx) => {
      const u = ctx.text || ctx.quoted?.text;
      if (!/^https?:\/\//i.test(u || '')) throw usageErr('Pásame un enlace que empiece con http.');
      const out = (await getText(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(u)}`)).trim();
      await ctx.card({ title: 'Acortador', rows: [['Original', clip(u, 60)], ['Corto', out]] });
    },
  },
  {
    name: 'tts', aliases: ['voz', 'hablar'], cat: 'utils', usage: '[es|en|ja...] <texto>', desc: 'Convierte texto en nota de voz',
    run: async (ctx) => {
      let lang = 'es'; let t = ctx.text || ctx.quoted?.text || '';
      if (ctx.args.length > 1 && /^[a-z]{2}(-[A-Z]{2})?$/.test(ctx.args[0])) { lang = ctx.args[0]; t = ctx.args.slice(1).join(' '); }
      if (!t) throw usageErr('Escribe el texto a decir.');
      if (t.length > 190) throw new CmdError('Máximo 190 caracteres.');
      const buf = await getBuf(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(t)}`);
      await ctx.send({ audio: buf, mimetype: 'audio/mpeg', ptt: true });
    },
  },
];
