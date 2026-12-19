// Álbum de fotos de WhatsApp: todas en un mismo grupo, con el texto debajo del grid.
// Se suben en paralelo para que lleguen rápido.
export async function sendAlbum(sock, jid, imgs, { caption, quoted } = {}) {
  const list = imgs.filter(Boolean);
  if (!list.length) return false;
  const qo = quoted ? { quoted } : undefined;
  if (list.length === 1) { await sock.sendMessage(jid, { image: list[0], caption }, qo); return true; }

  let parent = null;
  try { parent = await sock.sendMessage(jid, { album: { expectedImageCount: list.length, expectedVideoCount: 0 } }, qo); } catch { /* sin álbum nativo */ }

  const make = (b, i) => {
    const c = { image: b };
    if (i === 0 && caption) c.caption = caption;
    if (parent?.key) c.association = { type: 'MEDIA_ALBUM', parent };
    return c;
  };
  // Todas se envían a la vez; el orden lo fija el álbum
  const sent = await Promise.all(list.map((b, i) => sock.sendMessage(jid, make(b, i), !parent && i === 0 ? qo : undefined).catch(() => null)));
  return sent.some(Boolean);
}
