import fs from 'node:fs';
import path from 'node:path';
import { TMP } from '../config.js';
import { unwrap, ctype, MEDIA } from './msg.js';

// Cache: msgId -> { kind, mime, ptt, file, at }
const cache = new Map();
const MAX = 120;
const TTL = 45 * 60 * 1000;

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
  if (!id) return null;
  clean();
  return cache.get(id) || null;
}

async function downloadBuf(rt, key, message, mediaContent, mediaType) {
  const { WA } = await import('./wa.js');

  // Metodo 1: downloadMediaMessage con mensaje completo
  try {
    const b = await WA.downloadMediaMessage(
      { key, message },
      'buffer',
      {},
      { reuploadRequest: rt.sock?.updateMediaMessage },
    );
    if (b?.length) return Buffer.from(b);
  } catch { /* */ }

  // Metodo 2: solo el nodo de media
  try {
    const mt = Object.keys(mediaContent || {})[0] || mediaType;
    const b = await WA.downloadMediaMessage(
      { key, message: { [mt]: mediaContent?.[mt] || mediaContent } },
      'buffer',
      {},
      { reuploadRequest: rt.sock?.updateMediaMessage },
    );
    if (b?.length) return Buffer.from(b);
  } catch { /* */ }

  // Metodo 3: downloadContentFromMessage (stream)
  try {
    const node = mediaContent?.[mediaType] || mediaContent;
    const type = (MEDIA[mediaType] || mediaType || 'image').replace(/Message$/, '') || 'image';
    const stream = await WA.downloadContentFromMessage(node, type);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const b = Buffer.concat(chunks);
    if (b?.length) return b;
  } catch { /* */ }

  return null;
}

/** Captura media (sobre todo view-once) en cuanto llega el mensaje */
export async function captureViewOnce(rt, m) {
  try {
    const raw = m?.message;
    if (!raw || !m?.key?.id) return;

    const id = m.key.id;
    if (cache.has(id)) return;

    const hasVO = !!(raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension
      || raw.ephemeralMessage?.message?.viewOnceMessage
      || raw.ephemeralMessage?.message?.viewOnceMessageV2);

    const inner = unwrap(raw);
    const mt = ctype(inner);
    const kind = MEDIA[mt];
    if (!kind || !['image', 'video', 'audio'].includes(kind)) return;

    // Priorizar view-once; tambien cachear media normal por si acaso
    const c = inner[mt];
    if (!c) return;

    const buf = await downloadBuf(rt, m.key, raw, { [mt]: c }, mt);
    if (!buf?.length) return;

    const ext = kind === 'image' ? 'jpg' : kind === 'video' ? 'mp4' : (c.ptt ? 'ogg' : 'm4a');
    fs.mkdirSync(TMP, { recursive: true });
    const file = path.join(TMP, `vo-${id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20)}.${ext}`);
    fs.writeFileSync(file, buf);

    if (cache.size >= MAX) {
      const first = cache.keys().next().value;
      const old = cache.get(first);
      try { fs.rmSync(old.file, { force: true }); } catch { /* */ }
      cache.delete(first);
    }

    cache.set(id, {
      kind,
      mime: c.mimetype || null,
      ptt: !!c.ptt,
      file,
      at: Date.now(),
      viewOnce: hasVO,
    });
  } catch {
    // silencioso
  }
}
