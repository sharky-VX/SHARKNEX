import fs from 'node:fs';
import path from 'node:path';
import { UPLOADS, ASSETS } from '../config.js';

const cache = new Map();
export function bannerPath(rec) {
  if (rec?.banner) {
    const p = path.join(UPLOADS, rec.banner);
    if (fs.existsSync(p)) return p;
  }
  return path.join(ASSETS, 'banner.jpg');
}
export function bannerBuffer(rec) {
  const p = bannerPath(rec);
  const st = fs.statSync(p);
  const c = cache.get(p);
  if (c && c.m === st.mtimeMs) return c.buf;
  const buf = fs.readFileSync(p);
  cache.set(p, { m: st.mtimeMs, buf });
  return buf;
}
