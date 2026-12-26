// Moderación automática de imágenes en grupos: Ellen mira la imagen y, si rompe las reglas, pone advertencia
import { gemini } from './gemini.js';
import { db } from './db.js';
import { cfg } from '../config.js';
import { num } from './msg.js';

export async function autoModImage(rt, m, chat, sender) {
  const sock = rt.sock;
  const { WA } = await import('./wa.js');
  const buf = await WA.downloadMediaMessage(m, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage }).catch(() => null);
  if (!buf || buf.length < 500) return;
  const meta = await sock.groupMetadata(chat).catch(() => null);
  const reglas = (meta?.desc || '').slice(0, 600) || 'no hay reglas escritas';
  const raw = await gemini({
    system: 'Eres un moderador de un grupo de WhatsApp. Respondes solo JSON válido.',
    text: `Reglas del grupo: ${reglas}\nMira la imagen y responde SOLO este JSON: {"infringe": true|false, "razon": "frase corta"}.\ninfringe=true si la imagen es +18 o sexual explícita, violencia o gore, o spam/estafa, o rompe las reglas del grupo. Si es normal, infringe=false.`,
    image: { buffer: buf, mime: 'image/jpeg' }, key: cfg.geminiKey, maxTokens: 80, models: ['gemini-flash-lite-latest'],
  }).catch(() => '');
  const j = JSON.parse((raw.match(/\{[\s\S]*\}/) || ['{}'])[0] || '{}');
  if (!j.infringe) return;

  const w = ((db.chats.data.groups[chat] ||= {}).warns ||= {});
  const id = num(sender);
  const n = (w[id]?.n || 0) + 1;
  w[id] = { n, last: j.razon || 'imagen no permitida' };
  db.chats.save();
  // quita la imagen si el bot es admin
  await sock.sendMessage(chat, { delete: m.key }).catch(() => {});
  const name = m.pushName || 'usuario';
  if (n >= 3) {
    await sock.groupParticipantsUpdate(chat, [sender], 'remove').catch(() => {});
    delete w[id]; db.chats.save();
    return sock.sendMessage(chat, { text: `✦ EXPULSADO\n> ✎ @${name} llegó a 3 advertencias.\n> ✎ Última razón: ${j.razon || 'imagen no permitida'}`, mentions: [sender] });
  }
  await sock.sendMessage(chat, { text: `✦ ADVERTENCIA AUTOMÁTICA\n> ✎ Usuario: @${name}\n> ✎ Advertencias: ${n} de 3\n> ✎ Razón: ${j.razon || 'imagen no permitida'}`, mentions: [sender] });
}
