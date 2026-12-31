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
    name: 'voz', aliases: ['tts', 'hablar'], cat: 'utils', usage: '[idioma] <texto>', desc: 'Convierte texto en nota de voz (idioma opcional: es, en, ja...)',
    run: async (ctx) => {
      let lang = 'es'; let t = (ctx.text || ctx.quoted?.text || '').trim();
      const first = t.split(/\s+/)[0];
      if (/^[a-z]{2}(-[A-Za-z]{2})?$/.test(first) && t.length > first.length) { lang = first; t = t.slice(first.length).trim(); }
      if (!t) throw usageErr('Escribe el texto. Ej: .voz hola cómo estás');
      if (t.length > 1500) throw new CmdError('Máximo 1500 caracteres.', 'VOZ');
      // partir en trozos de hasta 180 caracteres, sin cortar palabras
      const parts = []; let cur = '';
      for (const w of t.split(/\s+/)) { if ((cur + ' ' + w).trim().length > 180) { parts.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
      if (cur) parts.push(cur);
      const { getBuf } = await import('../lib/http.js');
      const { ffmpeg, tmpFile, rm } = await import('../lib/media.js');
      const fs = (await import('node:fs')).default;
      const files = await Promise.all(parts.map(async (p) => {
        const buf = await getBuf(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(p)}`, { timeout: 20000 });
        const f = tmpFile('mp3'); fs.writeFileSync(f, buf); return f;
      }));
      const list = tmpFile('txt'); const out = tmpFile('ogg');
      fs.writeFileSync(list, files.map((f) => `file '${f}'`).join('\n'));
      try {
        await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c:a', 'libopus', '-b:a', '48k', '-ac', '1', '-ar', '48000', out]);
        await ctx.send({ audio: fs.readFileSync(out), mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: ctx.m });
      } finally { rm(list, out, ...files); }
    },
  },
  {
    name: 'ver',
    aliases: ['reveal', 'abrir', 'viewonce', 'vo'],
    cat: 'utils',
    usage: '(responde a imagen / video / audio / nota de voz)',
    desc: 'Revela media de una sola vez o cualquier media citado',
    run: async (ctx) => {
      const fs = (await import('node:fs')).default;
      const { getViewOnce, downloadAny, extractMediaNode } = await import('../lib/viewonce.js');
      const { unwrap, ctype } = await import('../lib/msg.js');
      const { CmdError } = await import('../lib/errors.js');

      let buf = null;
      let kind = null;
      let mime = null;
      let ptt = false;
      let lastErr = '';

      let qid = ctx.quoted?.id || null;
      let rawQuoted = null;
      let qParticipant = null;
      if (ctx.m?.message) {
        const outer = unwrap(ctx.m.message) || ctx.m.message;
        const tp = ctype(outer);
        const ci = outer?.[tp]?.contextInfo || outer?.contextInfo;
        if (ci) {
          qid = qid || ci.stanzaId || null;
          rawQuoted = ci.quotedMessage || null;
          qParticipant = ci.participant || null;
        }
      }

      let isThumb = false;
      const apply = (got) => {
        if (!got) return false;
        if (got.error) {
          // no pisar un error de descarga real con "sin nodo"
          if (!lastErr || lastErr.startsWith('sin nodo') || lastErr.startsWith('sin mediaKey')) {
            lastErr = got.error;
          } else if (!got.error.startsWith('sin nodo')) {
            lastErr = got.error;
          }
          return false;
        }
        if (!got.buf?.length) return false;
        buf = got.buf;
        kind = got.kind;
        mime = got.mime;
        ptt = !!got.ptt;
        isThumb = !!got.thumb;
        return true;
      };

      const tryDownload = async (keyBase, message) => {
        if (!message) return false;
        for (const fromMe of [true, false]) {
          const key = {
            remoteJid: keyBase?.remoteJid || ctx.chat,
            id: keyBase?.id || qid,
            participant: keyBase?.participant || qParticipant || undefined,
            fromMe,
          };
          const got = await downloadAny(ctx.rt, key, message);
          if (apply(got)) return true;
        }
        return false;
      };

      // 1) CACHE
      if (!buf && qid) {
        let cached = getViewOnce(qid);
        if (!cached?.file) {
          await new Promise((r) => setTimeout(r, 1200));
          cached = getViewOnce(qid);
        }
        if (cached?.file && fs.existsSync(cached.file)) {
          buf = fs.readFileSync(cached.file);
          kind = cached.kind;
          mime = cached.mime;
          ptt = !!cached.ptt;
        }
      }

      // 2) STORE
      if (!buf && qid && ctx.rt.store) {
        let stored = ctx.rt.store.get(qid);
        if (!stored?.message) {
          for (const [sid, val] of ctx.rt.store) {
            if (String(sid) === String(qid) || String(sid).includes(String(qid)) || String(qid).includes(String(sid))) {
              stored = val;
              break;
            }
          }
        }
        if (stored?.message) {
          await tryDownload(stored.key || { remoteJid: ctx.chat, id: qid, participant: qParticipant }, stored.message);
        }
      }

      // 3) quotedMessage (prioridad alta)
      if (!buf && rawQuoted) {
        await tryDownload(
          { remoteJid: ctx.chat, id: qid, participant: qParticipant },
          rawQuoted,
        );
      }

      // 4) ctx.quoted.msg
      if (!buf && ctx.quoted?.msg) {
        const mt = ctype(ctx.quoted.msg);
        const message = mt && ctx.quoted.msg[mt]
          ? { [mt]: ctx.quoted.msg[mt] }
          : ctx.quoted.msg;
        await tryDownload(ctx.quoted.key || { remoteJid: ctx.chat, id: qid }, message);
      }

      // 5) media() helper
      if (!buf) {
        const media = ctx.media(['image', 'video', 'audio', 'sticker', 'document']);
        if (media) {
          try {
            const b = await media.download();
            if (b?.length) {
              buf = Buffer.from(b);
              kind = media.kind;
              mime = media.mime;
              ptt = !!media.ptt;
            }
          } catch (e) {
            lastErr = (e.message || String(e)).slice(0, 80);
          }
        }
      }

      // 6) adjunto al .ver
      if (!buf && ctx.m?.message) {
        await tryDownload(ctx.m.key, ctx.m.message);
      }

      if (!buf || !kind) {
        const inStore = !!(qid && ctx.rt.store?.get(qid));
        const _qn = rawQuoted ? extractMediaNode(rawQuoted) : null;
        const hasQuoteMedia = !!( _qn && (_qn.content?.mediaKey || _qn.content?.directPath || _qn.content?.url || _qn.content?.jpegThumbnail) );
        throw new CmdError(
          'No pude revelar ese media.\n' +
          `> Cita: *${qid ? 'si' : 'no'}* · Store: *${inStore ? 'si' : 'no'}* · Keys: *${hasQuoteMedia ? 'si' : 'no'}*\n` +
          (lastErr ? `> Error: *${lastErr.slice(0, 100)}*\n` : '') +
          '> Responde sin abrir el view-once.\n' +
          '> Ideal: otra persona lo manda en grupo/privado.',
          'VER',
        );
      }

      if (kind === 'image') {
        await ctx.send({ image: buf, caption: isThumb ? '✦ *Revelado*\n> ✎ Miniatura (WhatsApp no dio el archivo completo)' : '✦ *Revelado*\n> ✎ Imagen' }, { quoted: ctx.m });
        return;
      }
      if (kind === 'video') {
        await ctx.send({ video: buf, mimetype: mime || 'video/mp4', caption: '✦ *Revelado*\n> ✎ Video' }, { quoted: ctx.m });
        return;
      }
      if (kind === 'sticker') {
        await ctx.send({ sticker: buf }, { quoted: ctx.m });
        return;
      }
      if (kind === 'document') {
        await ctx.send({
          document: buf,
          mimetype: mime || 'application/octet-stream',
          fileName: 'revelado.bin',
          caption: '✦ *Revelado*\n> ✎ Documento',
        }, { quoted: ctx.m });
        return;
      }

      // audio / nota de voz → se reenvía como nota de voz si era ptt
      const isPtt = ptt || /ogg|opus/i.test(mime || '');
      await ctx.send({
        audio: buf,
        mimetype: mime || (isPtt ? 'audio/ogg; codecs=opus' : 'audio/mp4'),
        ptt: isPtt,
      }, { quoted: ctx.m });
    },
  },
];
