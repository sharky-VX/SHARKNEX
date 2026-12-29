import fs from 'node:fs';
import path from 'node:path';
import { TMP } from '../config.js';
import { unwrap, ctype, MEDIA } from './msg.js';

const cache = new Map();
const MAX = 150;
const TTL = 60 * 60 * 1000;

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
  return cache.get(String(id)) || null;
}

export function putViewOnce(id, data) {
  if (!id || !data) return;
  clean();
  if (cache.size >= MAX) {
    const first = cache.keys().next().value;
    const old = cache.get(first);
    try { fs.rmSync(old.file, { force: true }); } catch { /* */ }
    cache.delete(first);
  }
  cache.set(String(id), { ...data, at: Date.now() });
}

/** Extrae el nodo de media de cualquier estructura (view-once, ephemeral, etc.) */
export function extractMediaNode(message) {
  if (!message || typeof message !== 'object') return null;
  const inner = unwrap(message);
  if (!inner) return null;
  const mt = ctype(inner);
  if (!mt || !MEDIA[mt]) return null;
  return { mediaType: mt, kind: MEDIA[mt], content: inner[mt], inner };
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/** Descarga media con varios metodos de Baileys */
export async function downloadAny(rt, key, message) {
  const { WA } = await import('./wa.js');
  const extracted = extractMediaNode(message);
  if (!extracted) return null;

  const { mediaType, kind, content } = extracted;

  // 1) downloadMediaMessage con mensaje original completo
  try {
    const b = await WA.downloadMediaMessage(
      { key, message },
      'buffer',
      {},
      { reuploadRequest: rt?.sock?.updateMediaMessage },
    );
    if (b?.length) return { buf: Buffer.from(b), kind, mime: content.mimetype, ptt: !!content.ptt };
  } catch { /* */ }

  // 2) downloadMediaMessage solo con el nodo de media
  try {
    const b = await WA.downloadMediaMessage(
      { key, message: { [mediaType]: content } },
      'buffer',
      {},
      { reuploadRequest: rt?.sock?.updateMediaMessage },
    );
    if (b?.length) return { buf: Buffer.from(b), kind, mime: content.mimetype, ptt: !!content.ptt };
  } catch { /* */ }

  // 3) downloadContentFromMessage
  try {
    const dlType = kind; // 'image' | 'video' | 'audio'
    const stream = await WA.downloadContentFromMessage(content, dlType);
    const b = await streamToBuffer(stream);
    if (b?.length) return { buf: b, kind, mime: content.mimetype, ptt: !!content.ptt };
  } catch { /* */ }

  return null;
}

/** Al recibir un mensaje: si tiene media, descargarlo y cachearlo */
export async function captureViewOnce(rt, m) {
  try {
    if (!m?.key?.id || !m?.message) return;
    const id = String(m.key.id);
    if (cache.has(id)) return;

    const extracted = extractMediaNode(m.message);
    if (!extracted) return;

    const got = await downloadAny(rt, m.key, m.message);
    if (!got?.buf?.length) return;

    fs.mkdirSync(TMP, { recursive: true });
    const ext = got.kind === 'image' ? 'jpg' : got.kind === 'video' ? 'mp4' : (got.ptt ? 'ogg' : 'm4a');
    const safe = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'x';
    const file = path.join(TMP, `vo-${safe}.${ext}`);
    fs.writeFileSync(file, got.buf);

    putViewOnce(id, {
      kind: got.kind,
      mime: got.mime || null,
      ptt: !!got.ptt,
      file,
    });
  } catch {
    // silencioso
  }
}
