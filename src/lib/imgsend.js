import { getBuf } from './http.js';

// Descarga la imagen aquí y la manda como archivo (WhatsApp no siempre puede abrir el enlace)
export async function sendImg(ctx, url, caption, opts = {}) {
  const buf = url ? await getBuf(url, { timeout: 12000 }).catch(() => null) : null;
  if (buf && buf.length > 500) return ctx.send({ image: buf, caption }, opts);
  return ctx.send({ text: caption }, opts);
}
