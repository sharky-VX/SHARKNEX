import fs from 'node:fs';
import path from 'node:path';
import { TMP } from '../config.js';
import { unwrap, ctype, MEDIA } from './msg.js';

const cache = new Map(); // id -> { kind, mime, ptt, file, at }
const MAX = 200;
const TTL = 2 * 60 * 60 * 1000; // 2 h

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
  while (cache.size >= MAX) {
    const first = cache.keys().next().value;
    const old = cache.get(first);
    try { fs.rmSync(old?.file, { force: true }); } catch { /* */ }
    cache.delete(first);
  }
  cache.set(String(id), { ...data, at: Date.now() });
}

/** Extrae nodo de media de cualquier wrapper (view-once, ephemeral, etc.) */
export function extractMediaNode(message) {
  if (!message || typeof message !== 'object') return null;

  // intentar unwrap normal
  const inner = unwrap(message) || message;
  let mt = ctype(inner);
  if (mt && MEDIA[mt]) {
    return { mediaType: mt, kind: MEDIA[mt], content: inner[mt], raw: message };
  }

  // busqueda profunda por si hay capas raras
  const stack = [message];
  const seen = new Set();
  while (stack.length) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
    seen.add(cur);
    for (const k of Object.keys(cur)) {
      if (MEDIA[k] && cur[k] && typeof cur[k] === 'object') {
        return { mediaType: k, kind: MEDIA[k], content: cur[k], raw: message };
      }
      if (k === 'message' && cur[k]) stack.push(cur[k]);
      if (/Message$/i.test(k) && cur[k]?.message) stack.push(cur[k].message);
      if (/Message$/i.test(k) && cur[k] && typeof cur[k] === 'object') stack.push(cur[k]);
    }
  }
  return null;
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
  const mime = content?.mimetype || null;
  const ptt = !!content?.ptt;

  const attempts = [
    // mensaje completo tal cual llego
    { key, message },
    // solo el nodo de media
    { key, message: { [mediaType]: content } },
    // envuelto otra vez como view-once (algunos servers lo piden asi)
    { key, message: { viewOnceMessage: { message: { [mediaType]: content } } } },
    { key, message: { viewOnceMessageV2: { message: { [mediaType]: content } } } },
  ];

  for (const payload of attempts) {
    try {
      const b = await WA.downloadMediaMessage(
        payload,
        'buffer',
        {},
        { reuploadRequest: rt?.sock?.updateMediaMessage },
      );
      if (b?.length) return { buf: Buffer.from(b), kind, mime, ptt };
    } catch { /* next */ }
  }

  // downloadContentFromMessage (stream)
  try {
    const stream = await WA.downloadContentFromMessage(content, kind);
    const b = await streamToBuffer(stream);
    if (b?.length) return { buf: b, kind, mime, ptt };
  } catch { /* */ }

  // reupload + retry
  try {
    if (rt?.sock?.updateMediaMessage) {
      await rt.sock.updateMediaMessage({ key, message: { [mediaType]: content } }).catch(() => {});
      const b = await WA.downloadMediaMessage(
        { key, message: { [mediaType]: content } },
        'buffer',
        {},
        { reuploadRequest: rt.sock.updateMediaMessage },
      );
      if (b?.length) return { buf: Buffer.from(b), kind, mime, ptt };
    }
  } catch { /* */ }

  return null;
}

/** Al recibir un mensaje: descargar y cachear media (view-once y normal) */
export async function captureViewOnce(rt, m) {
  try {
    if (!m?.key?.id || !m?.message) return;
    const id = String(m.key.id);
    if (cache.has(id)) return;

    const extracted = extractMediaNode(m.message);
    if (!extracted) return;

    // guardar mensaje crudo en store siempre
    try {
      rt.store.set(id, m);
      if (rt.store.size > 600) rt.store.delete(rt.store.keys().next().value);
    } catch { /* */ }

    const got = await downloadAny(rt, m.key, m.message);
    if (!got?.buf?.length) return;

    fs.mkdirSync(TMP, { recursive: true });
    const ext =
      got.kind === 'image' ? 'jpg'
        : got.kind === 'video' ? 'mp4'
          : got.kind === 'sticker' ? 'webp'
            : got.kind === 'document' ? 'bin'
              : (got.ptt ? 'ogg' : 'm4a');
    const safe = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'x';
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
