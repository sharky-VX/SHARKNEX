import { num } from './msg.js';

const cache = new Map(); // jid -> { t, meta }
const TTL = 5 * 60 * 1000;

export async function getMeta(sock, jid) {
  const c = cache.get(jid);
  if (c && Date.now() - c.t < TTL) return c.meta;
  const meta = await sock.groupMetadata(jid);
  cache.set(jid, { t: Date.now(), meta });
  return meta;
}
export const cachedMeta = (jid) => cache.get(jid)?.meta;
export const invalidate = (jid) => cache.delete(jid);

const idsOf = (p) => [p.id, p.lid, p.phoneNumber, p.jid].filter(Boolean).map(num);

export function findParticipant(meta, jids) {
  const set = new Set(jids.filter(Boolean).map(num));
  return meta?.participants?.find((p) => idsOf(p).some((i) => set.has(i)));
}
export const isAdminP = (p) => !!p && (p.admin === 'admin' || p.admin === 'superadmin' || p.admin === true);

// Evita que varios bots del mismo proceso hagan la misma acción de grupo a la vez
const locks = new Map();
export function once(key, ttl = 15000) {
  const now = Date.now();
  for (const [k, t] of locks) if (t < now) locks.delete(k);
  if (locks.has(key)) return false;
  locks.set(key, now + ttl);
  return true;
}
