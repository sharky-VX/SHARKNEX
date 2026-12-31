import fs from 'node:fs';
import path from 'node:path';
import { TMP } from '../config.js';
import { unwrap, ctype, MEDIA } from './msg.js';

const cache = new Map();
const MAX = 250;
const TTL = 3 * 60 * 60 * 1000;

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
  const s = String(id);
  if (cache.has(s)) return cache.get(s);
  for (const [k, v] of cache) {
    if (k.includes(s) || s.includes(k)) return v;
  }
  return null;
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

/** Convierte mediaKey / hashes a Buffer real (Baileys lo exige) */
function toBuf(v) {
  if (v == null) return v;
  if (Buffer.isBuffer(v)) return v;
  if (v instanceof Uint8Array) return Buffer.from(v);
  if (typeof v === 'string') {
    try { return Buffer.from(v, 'base64'); } catch { return v; }
  }
  if (v?.type === 'Buffer' && Array.isArray(v.data)) return Buffer.from(v.data);
  if (Array.isArray(v) && v.every((n) => typeof n === 'number')) return Buffer.from(v);
  if (typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length && keys.every((k) => /^\d+$/.test(k))) {
      const arr = keys.map(Number).sort((a, b) => a - b).map((k) => v[k]);
      return Buffer.from(arr);
    }
  }
  return v;
}

function normalizeContent(content) {
  if (!content || typeof content !== 'object') return content;
  const out = { ...content };
  // viewOnce flag a veces rompe la descarga
  delete out.viewOnce;
  for (const k of ['mediaKey', 'fileSha256', 'fileEncSha256', 'jpegThumbnail', 'streamingSidecar', 'midQualityFileSha256']) {
    if (out[k] != null) out[k] = toBuf(out[k]);
  }
  return out;
}

export function extractMediaNode(message) {
  if (!message || typeof message !== 'object') return null;

  const tryNode = (obj) => {
    if (!obj || typeof obj !== 'object') return null;
    const mt = ctype(obj);
    if (mt && MEDIA[mt] && obj[mt]) {
      return { mediaType: mt, kind: MEDIA[mt], content: normalizeContent(obj[mt]), raw: message };
    }
    return null;
  };

  let cur = message;
  for (let i = 0; i < 8 && cur; i++) {
    const hit = tryNode(cur);
    if (hit) return hit;
    const inner = unwrap(cur);
    if (inner && inner !== cur) { cur = inner; continue; }
    break;
  }

  const stack = [message];
  const seen = new Set();
  while (stack.length) {
    const cur2 = stack.pop();
    if (!cur2 || typeof cur2 !== 'object' || seen.has(cur2)) continue;
    seen.add(cur2);
    for (const k of Object.keys(cur2)) {
      if (MEDIA[k] && cur2[k] && typeof cur2[k] === 'object') {
        const c = cur2[k];
        if (c.mediaKey || c.directPath || c.url || c.jpegThumbnail) {
          return { mediaType: k, kind: MEDIA[k], content: normalizeContent(c), raw: message };
        }
      }
      if (k === 'message' && cur2[k]) stack.push(cur2[k]);
      if (/Message$/i.test(k) && cur2[k]) stack.push(cur2[k]);
      if (cur2[k]?.message) stack.push(cur2[k].message);
    }
  }
  return null;
}

async function streamToBuffer(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function keyVariants(key) {
  if (!key) return [{ fromMe: false }, { fromMe: true }];
  const jids = [...new Set([key.remoteJid, key.remoteJidAlt, key.remoteJidPn].filter(Boolean))];
  const parts = [...new Set([key.participant, key.participantAlt, key.participantPn].filter(Boolean))];
  const out = [];
  for (const remoteJid of (jids.length ? jids : [key.remoteJid])) {
    for (const fromMe of [true, false]) {
      out.push({ remoteJid, id: key.id, fromMe });
      for (const participant of parts) {
        out.push({ remoteJid, id: key.id, fromMe, participant });
      }
    }
  }
  const seen = new Set();
  return out.filter((k) => {
    const sig = `${k.remoteJid}|${k.id}|${k.fromMe}|${k.participant || ''}`;
    if (seen.has(sig)) return false;
    seen.add(sig);
    return true;
  });
}

export async function downloadAny(rt, key, message) {
  const { WA } = await import('./wa.js');
  const extracted = extractMediaNode(message);
  if (!extracted) return { error: 'sin nodo de media' };

  const { mediaType, kind, content } = extracted;
  const mime = content?.mimetype || null;
  const ptt = !!content?.ptt;
  const errors = [];

  // Si solo hay miniatura (quote de view-once sin archivo completo), usarla
  if (!content?.mediaKey && !content?.directPath && !content?.url) {
    const thumb = content?.jpegThumbnail ? toBuf(content.jpegThumbnail) : null;
    if (thumb?.length) {
      return { buf: thumb, kind: 'image', mime: 'image/jpeg', ptt: false, fromMe: !!key?.fromMe, thumb: true };
    }
    return { error: 'sin mediaKey/directPath/url (solo metadatos)' };
  }

  // tipos a probar (Baileys es sensible al string)
  const types = [...new Set([
    kind,
    mediaType.replace(/Message$/i, '').toLowerCase(),
    'image', 'video', 'audio', 'sticker', 'document',
  ])];

  // 1) downloadContentFromMessage
  for (const t of types) {
    try {
      const stream = await WA.downloadContentFromMessage(content, t);
      const b = await streamToBuffer(stream);
      if (b?.length) return { buf: b, kind, mime, ptt, fromMe: !!key?.fromMe };
    } catch (e) {
      errors.push(`stream/${t}: ${(e.message || e).toString().slice(0, 80)}`);
    }
  }

  // 2) downloadMediaMessage
  const keys = keyVariants(key);
  const messages = [
    { [mediaType]: content },
    message,
    { viewOnceMessageV2: { message: { [mediaType]: content } } },
    { viewOnceMessage: { message: { [mediaType]: content } } },
    { viewOnceMessageV2Extension: { message: { [mediaType]: content } } },
    { ephemeralMessage: { message: { [mediaType]: content } } },
  ];

  for (const k of keys) {
    for (const msg of messages) {
      try {
        const b = await WA.downloadMediaMessage(
          { key: k, message: msg },
          'buffer',
          {},
          { reuploadRequest: rt?.sock?.updateMediaMessage, logger: undefined },
        );
        if (b?.length) return { buf: Buffer.from(b), kind, mime, ptt, fromMe: k.fromMe };
      } catch (e) {
        errors.push(`dmm: ${(e.message || e).toString().slice(0, 60)}`);
      }
    }
  }

  // 3) reupload + stream
  if (rt?.sock?.updateMediaMessage) {
    for (const k of keys.slice(0, 3)) {
      try {
        await rt.sock.updateMediaMessage({ key: k, message: { [mediaType]: content } });
        for (const t of types.slice(0, 3)) {
          try {
            const stream = await WA.downloadContentFromMessage(content, t);
            const b = await streamToBuffer(stream);
            if (b?.length) return { buf: b, kind, mime, ptt, fromMe: k.fromMe };
          } catch (e) {
            errors.push(`reup/${t}: ${(e.message || e).toString().slice(0, 60)}`);
          }
        }
      } catch (e) {
        errors.push(`reup: ${(e.message || e).toString().slice(0, 60)}`);
      }
    }
  }

  // ultimo recurso: miniatura del mensaje
  try {
    const thumb = content?.jpegThumbnail ? toBuf(content.jpegThumbnail) : null;
    if (thumb?.length) {
      return { buf: thumb, kind: 'image', mime: 'image/jpeg', ptt: false, fromMe: !!key?.fromMe, thumb: true };
    }
  } catch { /* */ }

  return { error: errors.filter((v, i, a) => a.indexOf(v) === i).slice(0, 3).join(' | ') || 'descarga fallida' };
}

function saveBuf(id, got, key) {
  fs.mkdirSync(TMP, { recursive: true });
  const ext =
    got.kind === 'image' ? 'jpg'
      : got.kind === 'video' ? 'mp4'
        : got.kind === 'sticker' ? 'webp'
          : got.kind === 'document' ? 'bin'
            : (got.ptt ? 'ogg' : 'm4a');
  const safe = String(id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28) || 'x';
  const file = path.join(TMP, `vo-${safe}.${ext}`);
  fs.writeFileSync(file, got.buf);
  putViewOnce(id, {
    kind: got.kind,
    mime: got.mime || null,
    ptt: !!got.ptt,
    file,
    fromMe: got.fromMe ?? !!key?.fromMe,
  });
}

export async function captureViewOnce(rt, m) {
  try {
    if (!m?.key?.id || !m?.message) return;
    const id = String(m.key.id);

    try {
      if (!rt.store) rt.store = new Map();
      rt.store.set(id, { key: m.key, message: m.message, messageTimestamp: m.messageTimestamp, pushName: m.pushName });
      if (rt.store.size > 900) rt.store.delete(rt.store.keys().next().value);
    } catch { /* */ }

    if (cache.has(id)) return;

    const extracted = extractMediaNode(m.message);
    if (!extracted) return;

    let got = await downloadAny(rt, m.key, m.message);
    if (!got?.buf?.length) {
      await new Promise((r) => setTimeout(r, 1200));
      got = await downloadAny(rt, m.key, m.message);
    }
    if (!got?.buf?.length) return;
    saveBuf(id, got, m.key);
  } catch {
    // silencioso
  }
}
