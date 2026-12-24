// Reconocimiento de canciones (AudD). Funciona sin token; si hay AUDD_TOKEN lo usa.
import fs from 'node:fs';
import { ffmpeg, tmpFile, rm } from './media.js';
import { cfg } from '../config.js';

async function toMp3(buf) {
  const inp = tmpFile('bin'); const out = tmpFile('mp3');
  fs.writeFileSync(inp, buf);
  try {
    await ffmpeg(['-i', inp, '-t', '22', '-vn', '-ac', '1', '-ar', '44100', '-b:a', '128k', out], { timeout: 60000 });
    return fs.readFileSync(out);
  } finally { rm(inp, out); }
}

async function audd(mp3, ret) {
  const form = new FormData();
  form.append('file', new Blob([mp3], { type: 'audio/mpeg' }), 'clip.mp3');
  form.append('return', ret);
  form.append('market', 'us');
  if (cfg.auddKey) form.append('api_token', cfg.auddKey);
  const r = await fetch('https://api.audd.io/', { method: 'POST', body: form, signal: AbortSignal.timeout(40000) });
  const j = await r.json().catch(() => null);
  if (j?.status === 'success' && j.result) return j.result;
  throw new Error(j?.error?.error_message || 'vacío');
}

// Tres intentos: clip completo, con más servicios, y fragmento corto
export async function recognize(buf) {
  const mp3 = await toMp3(buf).catch(() => null);
  if (!mp3 || mp3.length < 800) return null;
  const attempts = [
    () => audd(mp3, 'apple_music,spotify,deezer'),
    () => audd(mp3, 'spotify,apple_music'),
    () => audd(mp3.subarray(0, Math.min(mp3.length, 900 * 1024)), 'spotify,apple_music,deezer'),
  ];
  for (const fn of attempts) {
    try {
      const r = await fn();
      if (r && (r.title || r.apple_music || r.spotify)) {
        const cover = r.apple_music?.artwork?.url?.replace('{w}x{h}', '600x600') || r.spotify?.album?.images?.[0]?.url || '';
        return { title: r.title || '', artist: r.artist || '', album: r.album || '', year: (r.release_date || '').slice(0, 4), cover, link: r.song_link || r.apple_music?.url || r.spotify?.external_urls?.spotify || '' };
      }
    } catch { /* siguiente intento */ }
  }
  return null;
}
