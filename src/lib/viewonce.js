import fs from 'node:fs';
import path from 'node:path';
import { TMP } from '../config.js';
import { unwrap, ctype, MEDIA } from './msg.js';

// Cache en memoria: msgId -> { kind, mime, ptt, file, at }
const cache = new Map();
const MAX = 80;
const TTL = 30 * 60 * 1000; // 30 min

function clean() {
  const now = Date.now();
  for (const [k, v] of cache) {
    if (now - v.at > TTL) {
      try { fs.rmSync(v.file, { force: true }); } catch { /* */ }
      cache.delete(k);
    }
  }
}

export function getViewOnce(id) {
  clean();
  return cache.get(id) || null;
}

export async function captureViewOnce(rt, m) {
  try {
    const raw = m?.message;
    if (!raw || !m?.key?.id) return;

    const hasVO = !!(raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension);
    if (!hasVO) return;

    const inner = unwrap(raw);
    const mt = ctype(inner);
    const kind = MEDIA[mt];
    if (!kind || !['image', 'video', 'audio'].includes(kind)) return;

    const id = m.key.id;
    if (cache.has(id)) return;

    const c = inner[mt];
    const { WA } = await import('./wa.js');
    const buf = await WA.downloadMediaMessage(
      { key: m.key, message: raw },
      'buffer',
      {},
      { reuploadRequest: rt.sock?.updateMediaMessage },
    );
    if (!buf?.length) return;

    const ext = kind === 'image' ? 'jpg' : kind === 'video' ? 'mp4' : 'ogg';
    const file = path.join(TMP, `vo-${id.slice(0, 16)}.${ext}`);
    fs.writeFileSync(file, buf);

    if (cache.size >= MAX) {
      const first = cache.keys().next().value;
      const old = cache.get(first);
      try { fs.rmSync(old.file, { force: true }); } catch { /* */ }
      cache.delete(first);
    }

    cache.set(id, {
      kind,
      mime: c?.mimetype || null,
      ptt: !!c?.ptt,
      file,
      at: Date.now(),
    });
  } catch (e) {
    // silencioso: si no se pudo cachear, .ver intentara otras vias
  }
}
