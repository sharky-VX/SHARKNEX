import fs from 'node:fs';
import { ffmpeg, tmpFile, rm } from './media.js';

const FONTS = ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf'];
const font = () => { const f = FONTS.find((x) => fs.existsSync(x)); return f ? `fontfile=${f}:` : ''; };

// Parte el texto en líneas cortas (estilo brat)
export function wrap(text, max = 14) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ');
  const lines = []; let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.join('\n').slice(0, 300);
}

export async function bratImage(text) {
  const tf = tmpFile('txt'); const out = tmpFile('png');
  fs.writeFileSync(tf, wrap(text));
  try {
    const vf = `drawtext=${font()}textfile=${tf}:fontcolor=black:fontsize=58:line_spacing=6:x=(w-text_w)/2:y=(h-text_h)/2`;
    await ffmpeg(['-f', 'lavfi', '-i', 'color=c=0x8ACF00:s=512x512', '-vf', vf, '-frames:v', '1', out], { timeout: 60000 });
    return fs.readFileSync(out);
  } finally { rm(tf, out); }
}
