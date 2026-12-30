import fs from 'node:fs';
import path from 'node:path';
import { TMP } from '../config.js';
import { unwrap, ctype, MEDIA } from './msg.js';

const cache = new Map(); // id -> { kind, mime, ptt, file, at, fromMe }
const MAX = 200;
const TTL = 2 * 60 * 60 * 1000;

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

export function extractMediaNode(message) {
  if (!message || typeof message !== 'object') return null;

  const inner = unwrap(message) || message;
  let mt = ctype(inner);
  if (mt && MEDIA[mt]) {
    return { mediaType: mt, kind: MEDIA[mt], content: inner[mt], raw: message };
  }

  const stack = [message];
  const seen = new Set();
  while (stack.length) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
    seen.add(cur);
    for (const k of Object.keys(cur)) {
      if (MEDIA[k] && cur[k] && typeof cur[k] === 'object' && (cur[k].mediaKey || cur[k].url || cur[k].directPath)) {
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

function keyVariants(key) {
  if (!key) return [];
  const jids = [...new Set([key.remoteJid, key.remoteJidAlt, key.remoteJidPn].filter(Boolean))];
  const parts = [...new Set([key.participant, key.participantAlt, key.participantPn].filter(Boolean))];
  const out = [];
  for (const remoteJid of (jids.length ? jids : [key.remoteJid])) {
    for (const fromMe of [!!key.fromMe, !key.fromMe, true, false]) {
      out.push({ remoteJid, id: key.id, fromMe, participant: key.participant });
      for (const participant of parts) {
        out.push({ remoteJid, id: key.id, fromMe, participant });
      }
    }
  }
  // dedupe
  const seen = new Set();
  return out.filter((k) => {
    const sig = `${k.remoteJid}|${k.id}|${k.fromMe}|${k.participant || ''}`;
    if (seen.has(sig)) return false;
    seen.add(sig);
    return true;
  });
}

/** Descarga media con varios metodos y variantes de key */
export async function downloadAny(rt, key, message) {
  const { WA } = await import('./wa.js');
  const extracted = extractMediaNode(message);
  if (!extracted) return null;

  const { mediaType, kind, content } = extracted;
  const mime = content?.mimetype || null;
  const ptt = !!content?.ptt;

  const keys = keyVariants(key);
  const messages = [
    message,
    { [mediaType]: content },
    { viewOnceMessage: { message: { [mediaType]: content } } },
    { viewOnceMessageV2: { message: { [mediaType]: content } } },
    { viewOnceMessageV2Extension: { message: { [mediaType]: content } } },
    { ephemeralMessage: { message: { [mediaType]: content } } },
    { ephemeralMessage: { message: { viewOnceMessageV2: { message: { [mediaType]: content } } } } },
  ];

  for (const k of keys) {
    for (const msg of messages) {
      try {
        const b = await WA.downloadMediaMessage(
          { key: k, message: msg },
          'buffer',
          {},
          { reuploadRequest: rt?.sock?.updateMediaMessage },
        );
        if (b?.length) return { buf: Buffer.from(b), kind, mime, ptt, fromMe: k.fromMe };
      } catch { /* next */ }
    }
  }

  // stream directo (no depende tanto del key)
  try {
    const stream = await WA.downloadContentFromMessage(content, kind);
    const b = await streamToBuffer(stream);
    if (b?.length) return { buf: b, kind, mime, ptt, fromMe: !!key?.fromMe };
  } catch { /* */ }

  // reupload + retry
  try {
    if (rt?.sock?.updateMediaMessage) {
      for (const k of keys) {
        try {
          await rt.sock.updateMediaMessage({ key: k, message: { [mediaType]: content } });
          const b = await WA.downloadMediaMessage(
            { key: k, message: { [mediaType]: content } },
            'buffer',
            {},
            { reuploadRequest: rt.sock.updateMediaMessage },
          );
          if (b?.length) return { buf: Buffer.from(b), kind, mime, ptt, fromMe: k.fromMe };
        } catch { /* next */ }
      }
    }
  } catch { /* */ }

  return null;
}

/** Captura al llegar: guarda store + descarga a disco */
export async function captureViewOnce(rt, m) {
  try {
    if (!m?.key?.id || !m?.message) return;
    const id = String(m.key.id);
    if (cache.has(id)) return;

    const extracted = extractMediaNode(m.message);
    if (!extracted) return;

    // store con key completa (fromMe incluido)
    try {
      rt.store.set(id, { key: m.key, message: m.message, messageTimestamp: m.messageTimestamp });
      if (rt.store.size > 800) rt.store.delete(rt.store.keys().next().value);
    } catch { /* */ }

    const got = await downloadAny(rt, m.key, m.message);
    if (!got?.buf?.length) {
      // reintento corto (a veces el media aun no esta listo)
      await new Promise((r) => setTimeout(r, 1500));
      const got2 = await downloadAny(rt, m.key, m.message);
      if (!got2?.buf?.length) return;
      return saveBuf(id, got2, m.key);
    }
    return saveBuf(id, got, m.key);
  } catch {
    // silencioso
  }
}

function saveBuf(id, got, key) {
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
    fromMe: got.fromMe ?? !!key?.fromMe,
  });
}
