// Ellen: cuadros de videos/stickers animados y reconocimiento de canciones
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ffmpeg, tmpFile, rm } from './media.js';
import { cfg } from '../config.js';
import { findAudio } from './musicfind.js';

// Formato real por los primeros bytes (evita errores con stickers y GIFs)
export function realExt(buf) {
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'webp';
  if (buf.subarray(0, 3).toString() === 'GIF') return 'gif';
  if (buf.length > 8 && buf.subarray(4, 8).toString() === 'ftyp') return 'mp4';
  return null;
}

// Varios cuadros (1 por segundo, máx. 4) de un video, GIF o sticker animado
export async function frames(buf, ext = 'mp4', n = 4) {
  const inp = tmpFile(realExt(buf) || ext);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ef-'));
  const pattern = path.join(dir, 'f%d.jpg');
  fs.writeFileSync(inp, buf);
  try {
    await ffmpeg(['-i', inp, '-vf', 'fps=1,scale=512:-2', '-frames:v', String(n), '-q:v', '5', pattern], { timeout: 60000 });
    return fs.readdirSync(dir).sort().map((f) => ({ buffer: fs.readFileSync(path.join(dir, f)), mime: 'image/jpeg' }));
  } catch { return []; }
  finally { rm(inp); fs.rmSync(dir, { recursive: true, force: true }); }
}

// Reconoce una canción (AudD). Devuelve { title, artist, album } o null
export async function recognizeSong(buf) {
  if (!cfg.auddKey) return null;
  const inp = tmpFile('bin'); const out = tmpFile('mp3');
  fs.writeFileSync(inp, buf);
  try {
    await ffmpeg(['-i', inp, '-t', '22', '-vn', '-ac', '1', '-ar', '44100', '-b:a', '128k', out]);
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(out)], { type: 'audio/mpeg' }), 'clip.mp3');
    form.append('api_token', cfg.auddKey);
    form.append('return', 'apple_music,spotify');
    const r = await fetch('https://api.audd.io/', { method: 'POST', body: form, signal: AbortSignal.timeout(40000) });
    const hit = (await r.json())?.result;
    if (!hit) return null;
    const cover = hit.apple_music?.artwork?.url?.replace('{w}x{h}', '600x600') || hit.spotify?.album?.images?.[0]?.url || '';
    const link = hit.song_link || hit.apple_music?.url || hit.spotify?.external_urls?.spotify || '';
    return { title: hit.title, artist: hit.artist, album: hit.album || '', cover, link, year: (hit.release_date || '').slice(0, 4) };
  } catch { return null; } finally { rm(inp, out); }
}

// Canción completa tras reconocerla (la búsqueda corre a la vez que la ficha se manda)
export async function fullTrack(ctx, hit) {
  const q = `${hit.artist || ''} ${hit.title || ''}`.trim();
  if (!q) return;
  const got = await findAudio(q).catch(() => null);
  if (!got?.file) return;
  try {
    await ctx.send({ audio: { url: got.file }, mimetype: 'audio/mp4', fileName: `${q}.m4a` }, { quoted: ctx.m });
  } finally { fs.rm(got.file, { force: true }, () => {}); }
}
