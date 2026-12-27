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
// Regla: ningún sticker animado pasa de 1 MB. Si pesa más, se vuelve a codificar con menos
// calidad y resolución, sin cambiar la duración.
const fitOneMB = async (buf, sec) => {
  const plan = [{ fps: 15, q: 40, size: 512 }, { fps: 15, q: 30, size: 480 }, { fps: 12, q: 22, size: 400 },
    { fps: 12, q: 14, size: 360 }, { fps: 10, q: 10, size: 320 }, { fps: 10, q: 5, size: 256 }];
  for (const t of plan) {
    const w = await withTimeout(webp(buf, sec, t.fps, t.q, t.size), 90000).catch(() => null);
    if (w && w.length >= 2500 && isAnimatedWebp(w) && w.length <= MAX_WEBP) return w;
  }
  return null;
};
// Imagen fija -> sticker animado de la duración del audio, máximo 1 MB.
// Una imagen fija no necesita muchos fotogramas, así que se codifica rápido.
export async function imageToAnimFit(buf, ext = 'jpg', sec = 10) {
  const plan = [{ fps: 2, q: 50, size: 512 }, { fps: 2, q: 35, size: 512 }, { fps: 2, q: 25, size: 400 }, { fps: 2, q: 15, size: 320 }, { fps: 2, q: 8, size: 256 }];
  const inp = tmpFile(ext); fs.writeFileSync(inp, buf);
  try {
    for (const t of plan) {
      const out = tmpFile('webp');
      try {
        await ffmpeg(['-y', '-loop', '1', '-t', String(sec), '-i', inp, '-vf', `fps=${t.fps},scale=${t.size}:${t.size}:force_original_aspect_ratio=increase:flags=lanczos,crop=${t.size}:${t.size},format=yuva420p`, '-c:v', 'libwebp', '-q:v', String(t.q), '-compression_level', '2', '-loop', '0', '-an', out], { timeout: 90000 });
        const w = fs.readFileSync(out);
        if (w.length >= 2500 && isAnimatedWebp(w) && w.length <= MAX_WEBP) return w;
      } catch { /* siguiente calidad */ } finally { rm(out); }
    }
    return null;
  } finally { rm(inp); }
}
export const sendSoundSticker = async (sock, jid, webpIn, opus, quoted, seconds) => {
  const { withExif } = await import('./media.js');
  const { authorOf } = await import('./stickerauthor.js');
  let webp = webpIn;
  if (webp.length > MAX_WEBP) {
    const fitted = await fitOneMB(webp, seconds || 10);
    if (!fitted) throw new Error('No se pudo hacer el sticker de 1 MB o menos');
    webp = fitted;
  }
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
const webp = (buf, sec, fps, q, size = SIZE) => ff(buf, 'webp', (o) => ['-y', '-ss', '0', '-t', String(sec), '-an', '-vf', vf(fps).replace(`scale=${SIZE}:${SIZE}`, `scale=${size}:${size}`).replace(`crop=${SIZE}:${SIZE}`, `crop=${size}:${size}`), '-frames:v', String(Math.max(6, Math.ceil(sec * fps))), '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '2', '-q:v', String(q), '-loop', '0', '-fps_mode', 'cfr', o]);

// Reglas: duración = la del video, o 30 s exactos si es más largo (nunca se acorta).
// Calidad según el largo: más corto = más calidad y más rápido. Si pesa más de 1 MB,
// un reintento con menos calidad. Cada codificación tiene límite de tiempo.
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo')), ms))]);
export async function buildAnimated(buf, sec) {
  // regla: máximo 1 MB SIEMPRE. Se empieza con la mejor calidad y se baja calidad y resolución
  // hasta que quepa. Nunca se cambia la duración (30 s exactos o la del video).
  const q = sec <= 6 ? 60 : sec <= 12 ? 52 : sec <= 20 ? 44 : 36;
  const plan = [
    { fps: 20, q, size: 512 }, { fps: 15, q: q - 14, size: 512 }, { fps: 15, q: 30, size: 480 },
    { fps: 12, q: 22, size: 400 }, { fps: 12, q: 14, size: 360 }, { fps: 10, q: 10, size: 320 }, { fps: 10, q: 5, size: 256 },
  ];
  for (const t of plan) {
    const w = await withTimeout(webp(buf, sec, t.fps, Math.max(3, t.q), t.size), 90000).catch(() => null);
    if (w && w.length >= 2500 && isAnimatedWebp(w) && w.length <= MAX_WEBP) return w;
  }
  throw new Error('No se pudo hacer un sticker de 1 MB o menos');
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
