// .ss: sticker animado + audio (portado del bot antiguo)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { ffmpeg, tmpFile, rm } from './media.js';

const require = createRequire(import.meta.url);
const SS = require('./soundsticker.cjs');
export const { isAnimatedWebp } = SS;
// Duración del audio adjunto: WhatsApp la usa para saber cuánto suena el sticker
// Todo sticker con audio lleva la misma descripción: 𓆩 𝗦𝗛𝗔𝗥𝗞𝗡𝗘𝗫𝕏 𓆪 ° @usuario
export const sendSoundSticker = async (sock, jid, webp, opus, quoted, seconds) => {
  const { withExif } = await import('./media.js');
  const { authorOf } = await import('./stickerauthor.js');
  const tagged = await withExif(webp, 'SHARKNEX', authorOf(quoted?.pushName)).catch(() => webp);
  return SS.sendSoundSticker(sock, jid, tagged, opus, quoted, seconds);
};
const SIZE = 512;
const MAX_SEC = 30;
const MAX_WEBP = 1000 * 1024;

const ff = async (buf, outExt, args) => {
  const inp = tmpFile('bin'); const out = tmpFile(outExt);
  fs.writeFileSync(inp, buf);
  try { await ffmpeg(['-i', inp, ...args(out)], { timeout: 180000 }); return fs.readFileSync(out); } finally { rm(inp, out); }
};

export function probeSec(buf) {
  return new Promise((resolve) => {
    const tmp = path.join(os.tmpdir(), `ss_${Date.now()}.mp4`);
    fs.writeFileSync(tmp, buf);
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', tmp], { timeout: 20000 }, (err, out) => {
      rm(tmp);
      const n = parseFloat(String(out || '').trim());
      resolve(!err && n > 0.4 ? Math.min(MAX_SEC, Math.ceil(n * 10) / 10) : 8);
    });
  });
}

const vf = (fps) => [`fps=${fps}`, `scale=${SIZE}:${SIZE}:force_original_aspect_ratio=increase:flags=lanczos`, `crop=${SIZE}:${SIZE}`, 'setsar=1', 'format=yuva420p'].join(',');
const webp = (buf, sec, fps, q) => ff(buf, 'webp', (o) => ['-y', '-ss', '0', '-t', String(sec), '-an', '-vf', vf(fps), '-frames:v', String(Math.max(6, Math.ceil(sec * fps))), '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '5', '-q:v', String(q), '-loop', '0', '-fps_mode', 'cfr', o]);

// Siempre la duración completa (máx. 30 s) y máximo 1 MB.
// Búsqueda de la mejor calidad a 20 fps que quepa en 1 MB; solo si no cabe, baja los fps.
export async function buildAnimated(buf, sec) {
  let lo = 8, hi = 75, best = null;
  // menos pruebas cuando el video es corto: sale más rápido (los largos siguen con búsqueda completa)
  const iters = sec <= 5 ? 3 : sec <= 12 ? 4 : 6;
  for (let i = 0; i < iters && lo <= hi; i++) {
    const q = Math.floor((lo + hi) / 2);
    const w = await webp(buf, sec, 20, q).catch(() => null);
    if (w && w.length >= 2500 && isAnimatedWebp(w) && w.length <= MAX_WEBP) { best = w; lo = q + 1; }
    else hi = q - 1;
  }
  if (best) return best;
  for (const fps of [15, 12, 10]) {
    const w = await webp(buf, sec, fps, 12).catch(() => null);
    if (w && w.length >= 2500 && isAnimatedWebp(w) && w.length <= MAX_WEBP) return w;
  }
  throw new Error('No se pudo generar la animación');
}

export async function buildOpus(buf, sec) {
  for (const s of [sec, Math.min(sec, 12), 8, 5]) {
    try {
      const o = await ff(buf, 'ogg', (out) => ['-y', '-ss', '0', '-t', String(s), '-vn', '-c:a', 'libopus', '-b:a', '48k', '-ar', '48000', '-ac', '1', '-application', 'voip', out]);
      if (o?.length > 50) return o;
    } catch { /* siguiente */ }
  }
  return null;
}

// Sticker estático -> animación de `sec` segundos (para poder llevar audio)
export async function staticToAnim(buf, ext = 'webp', sec = 10) {
  const inp = tmpFile(ext); const out = tmpFile('webp');
  fs.writeFileSync(inp, buf);
  try {
    await ffmpeg(['-loop', '1', '-t', String(sec), '-i', inp, '-vf', 'fps=10,scale=512:512:force_original_aspect_ratio=increase:flags=lanczos,crop=512:512,format=rgba', '-c:v', 'libwebp', '-q:v', '60', '-loop', '0', '-an', out], { timeout: 120000 });
    return fs.readFileSync(out);
  } finally { rm(inp, out); }
}
