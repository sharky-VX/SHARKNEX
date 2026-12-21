// Utilidades de velocidad: caché de fotos de perfil y límite de espera
const pics = new Map(); // jid -> { url, t }
const PIC_TTL = 15 * 60e3;

export const timeout = (p, ms, fallback = null) =>
  Promise.race([Promise.resolve(p).catch(() => fallback), new Promise((r) => setTimeout(() => r(fallback), ms))]);

// Foto de perfil: caché 15 min y máximo 2 s de espera (si no llega, se manda sin foto)
export async function picOf(sock, jid) {
  const c = pics.get(jid);
  if (c && Date.now() - c.t < PIC_TTL) return c.url;
  const url = await timeout(sock.profilePictureUrl(jid, 'image'), 2000, null);
  pics.set(jid, { url, t: Date.now() });
  if (pics.size > 2000) pics.delete(pics.keys().next().value);
  return url;
}
