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

// Duración completa (máx. 30 s), máximo 1 MB y rápido: una pasada con calidad según la duración.
// Solo si pesa más de 1 MB se hacen hasta dos reintentos con menos calidad.
export async function buildAnimated(buf, sec) {
  const base = sec <= 12 ? 55 : sec <= 20 ? 42 : 34;
  const plan = [{ fps: 20, q: base }, { fps: 20, q: base - 12 }, { fps: 15, q: base - 18 }];
  for (const t of plan) {
    const w = await webp(buf, sec, t.fps, Math.max(8, t.q)).catch(() => null);
    if (w && w.length >= 2500 && isAnimatedWebp(w) && w.length <= MAX_WEBP) return w;
  }
  // último recurso: que siempre salga, con la duración completa
  const w = await webp(buf, sec, 12, 10).catch(() => null);
  if (w && isAnimatedWebp(w)) return w;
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
