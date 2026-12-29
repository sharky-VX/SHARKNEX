import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { cfg, TMP } from '../config.js';
import { CmdError } from './errors.js';

const rid = () => crypto.randomBytes(6).toString('hex');
export const tmpFile = (ext) => path.join(TMP, `${rid()}.${ext}`);
export const rm = (...files) => { for (const f of files) if (f) fs.rm(f, { force: true }, () => {}); };

function run(cmd, args, { timeout = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('tiempo agotado')); }, timeout);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(t); reject(e.code === 'ENOENT' ? Object.assign(new Error(`${cmd} no está instalado`), { missing: true }) : e); });
    p.on('close', (c) => { clearTimeout(t); c === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').slice(-2).join(' ') || `${cmd} salió con ${c}`)); });
  });
}

export const ffmpeg = (args, o) => run('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], o);

// ───────── yt-dlp ─────────
export async function ytdlp(url, kind) {
  const id = rid();
  const out = path.join(TMP, `${id}.%(ext)s`);
  const fmt = kind === 'audio'
    ? 'ba[ext=m4a]/ba/b'
    : '18/b[height<=480][ext=mp4]/b[height<=720][ext=mp4]/b[ext=mp4]/b';
  const args = ['--no-playlist', '--no-warnings', '--no-progress', '--js-runtimes', 'node', '--remote-components', 'ejs:github', '-q', '--socket-timeout', '15',
    '--print', 'before_dl:@@%(title)s@@%(duration_string)s@@%(uploader)s@@%(thumbnail)s', '--no-simulate',
    '--max-filesize', `${cfg.maxFileMB}M`, '--concurrent-fragments', '4', '-f', fmt, '-o', out];
  if (cfg.ytdlpCookies) args.push('--cookies', cfg.ytdlpCookies);
  // proxy propio (YTDLP_PROXY, p. ej. http://usuario:clave@host:puerto) para salir por otra IP
  if (cfg.ytdlpProxy) args.push('--proxy', cfg.ytdlpProxy);
  args.push(url);
  let stdout = '';
  try {
    stdout = await run(cfg.ytdlp, args, { timeout: 150000 });
  } catch (e) {
    if (e.missing) throw new CmdError('Falta yt-dlp en el servidor (pkg install yt-dlp / pip install -U yt-dlp).', 'DESCARGAS');
    throw new CmdError(`No pude descargarlo: ${e.message.slice(0, 140)}`, 'DESCARGAS');
  }
  const f = fs.readdirSync(TMP).find((n) => n.startsWith(`${id}.`) && !n.endsWith('.part') && !n.endsWith('.ytdl'));
  if (!f) throw new CmdError('La descarga no generó ningún archivo.', 'DESCARGAS');
  let file = path.join(TMP, f);
  if (kind === 'audio' && !/\.(m4a|mp3|aac)$/i.test(file)) {
    const conv = tmpFile('m4a');
    await ffmpeg(['-i', file, '-vn', '-c:a', 'aac', '-b:a', '128k', conv]);
    rm(file); file = conv;
  }
  const line = stdout.split('\n').find((l) => l.startsWith('@@')) || '';
  const [, title, duration, uploader, thumb] = line.split('@@');
  const clean = (v) => (v && v !== 'NA' ? v : '');
  return { file, meta: { title: clean(title), duration: clean(duration), uploader: clean(uploader), thumb: clean(thumb) } };
}

// ───────── Stickers ─────────
function exifFor(pack, author) {
  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id': 'sharknex', 'sticker-pack-name': pack, 'sticker-pack-publisher': author, emojis: [''],
  }), 'utf8');
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  const exif = Buffer.concat([head, json]);
  exif.writeUIntLE(json.length, 14, 4);
  return exif;
}

export async function withExif(webp, pack, author) {
  const mod = await import('node-webpmux');
  const { Image } = mod.default || mod;
  const img = new Image();
  await img.load(webp);
  img.exif = exifFor(pack, author);
  return img.save(null);
}

export async function readExifMeta(webp) {
  try {
    const mod = await import('node-webpmux');
    const { Image } = mod.default || mod;
    const img = new Image();
    await img.load(webp);
    const raw = img.exif?.toString('utf8') || '';
    const j = JSON.parse(raw.slice(raw.indexOf('{')));
    return { pack: j['sticker-pack-name'] || '', author: j['sticker-pack-publisher'] || '' };
  } catch { return { pack: '', author: '' }; }
}

// Siempre cuadrado 512x512, recortado al centro, sin bordes
const SQ = 'scale=512:512:force_original_aspect_ratio=increase:flags=lanczos,crop=512:512,format=rgba';

export async function toWebp(buffer, { animated, pack, author, seconds = 6 }) {
  const inp = tmpFile(animated ? 'mp4' : 'img');
  const outp = tmpFile('webp');
  fs.writeFileSync(inp, buffer);
  try {
    if (!animated) {
      await ffmpeg(['-i', inp, '-vf', SQ, '-c:v', 'libwebp', '-lossless', '0', '-q:v', '65', '-an', outp]);
    } else {
      // máximo 1 MB por sticker, siempre con la duración completa (solo baja calidad/fps si hace falta)
      const tries = [{ fps: 20, q: 40, s: 512 }, { fps: 20, q: 30, s: 512 }, { fps: 15, q: 26, s: 512 }, { fps: 15, q: 20, s: 400 }, { fps: 12, q: 16, s: 320 }];
      for (const t of tries) {
        const vf = SQ.replaceAll('512', String(t.s));
        await ffmpeg(['-t', String(seconds), '-i', inp, '-vf', `fps=${t.fps},${vf}`, '-c:v', 'libwebp', '-q:v', String(t.q),
          '-loop', '0', '-preset', 'default', '-an', '-fps_mode', 'passthrough', outp]);
        if (fs.statSync(outp).size <= 1000 * 1024) break;
      }
    }
    return await withExif(fs.readFileSync(outp), pack, author);
  } finally { rm(inp, outp); }
}

export async function webpToPng(buffer) {
  const inp = tmpFile('webp');
  const outp = tmpFile('png');
  fs.writeFileSync(inp, buffer);
  try {
    await ffmpeg(['-i', inp, '-frames:v', '1', outp]);
    return fs.readFileSync(outp);
  } finally { rm(inp, outp); }
}

// limpia temporales viejos
export function cleanTmp() {
  const lim = Date.now() - 30 * 60 * 1000;
  try { for (const f of fs.readdirSync(TMP)) { const p = path.join(TMP, f); if (fs.statSync(p).mtimeMs < lim) fs.rmSync(p, { force: true }); } } catch { /* */ }
}
